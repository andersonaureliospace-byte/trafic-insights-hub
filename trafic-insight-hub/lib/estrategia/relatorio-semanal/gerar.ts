// Dez/2026: Relatório semanal — gera, pra cada conta da carteira, o feedback da semana fechada e deixa em
// Feedback → Programados pra revisão (nada sai sozinho: o envio é no botão "Enviar" / "Enviar todos os aprovados").
// Roda segunda de madrugada pelas Auditorias (várias batidas, cada uma gera o que der no tempo) e também pelo botão
// "Gerar relatórios da semana" da aba Feedback. Conta que já tem o relatório daquela semana é pulada (não duplica).
// Guarda o texto da IA (ia_texto) e os números/ações (dados) junto do feedback, pro histórico e pra conferência.

import type { SupabaseClient } from "@supabase/supabase-js";
import { calendarSP } from "@/lib/estrategia/calc";
import type { Acc } from "@/lib/estrategia/auditorias/checks";
import { resolveClientGroup } from "@/lib/feedbacks/core";
import { gravarAgendados, lerAgendados } from "@/lib/feedbacks/agendados";
import { ROTINA_HORA_UTC, ROTINA_TITULO } from "@/lib/estrategia/rotina-clientes/gerar";
import { dadosDaSemana, resumoFeito, semanasFechadas } from "./dados";
import { escreverRelatorio, fatosParaIA } from "./texto";
import { salvarGraficoSemana } from "./grafico";

export const CONTEXTO_SEMANA_KEY = "feedback_contexto_semana"; // { texto, em } — tópicos que o estrategista escreve no domingo
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

export function tituloDaSemana(hoje = calendarSP().today): string {
  const { atual } = semanasFechadas(hoje);
  return `${ROTINA_TITULO} · Relatório semanal ${ddmm(atual.since)} a ${ddmm(atual.until)}`;
}

export interface GerarRelatoriosResultado {
  criados: string[];
  pulados: Array<{ cliente: string; motivo: string }>;
  erros: Array<{ cliente: string; erro: string }>;
  faltam: number; // contas ainda sem relatório (pra continuar em outra chamada)
  tentadas: string[]; // contas tentadas nesta chamada (criadas, puladas ou com erro)
  parouNaIA?: boolean;
}

export async function gerarRelatorios(
  db: SupabaseClient,
  ownerId: string,
  token: string,
  carteira: Acc[],
  opts: { deadlineMs: number; max?: number; pular?: string[] }, // pular = contas já tentadas nesta rodada (botão da tela)
): Promise<GerarRelatoriosResultado> {
  const hoje = calendarSP().today;
  const titulo = tituloDaSemana(hoje);
  const out: GerarRelatoriosResultado = { criados: [], pulados: [], erros: [], faltam: 0, tentadas: [] };

  // contas que já têm o relatório desta semana (qualquer status) — não duplica
  const { data: ja } = await db.from("client_feedbacks").select("ad_account_id").eq("user_id", ownerId).eq("titulo", titulo).limit(1000);
  const feitas = new Set((ja ?? []).map((r) => String(r.ad_account_id).replace(/^act_/, "")));
  const pular = new Set(opts.pular ?? []);
  const fila = carteira.filter((a) => !feitas.has(a.id) && !pular.has(a.id));

  // contexto da semana (só vale se foi escrito nos últimos 8 dias)
  const { data: ctxRow } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", ownerId).eq("pref_key", CONTEXTO_SEMANA_KEY).maybeSingle();
  const ctx = ctxRow?.pref_value as { texto?: string; em?: string } | null;
  const contexto = ctx?.texto && ctx.em && Date.now() - Date.parse(ctx.em) < 8 * 86_400_000 ? ctx.texto : null;

  const novos: Array<{ id: string; cliente: string }> = [];
  let feitosAgora = 0;
  for (const acc of fila) {
    if (Date.now() > opts.deadlineMs - 12_000 || (opts.max != null && feitosAgora >= opts.max)) break;
    feitosAgora++;
    out.tentadas.push(acc.id);
    try {
      const grupo = await resolveClientGroup(db, ownerId, acc.id);
      if (!grupo) {
        out.pulados.push({ cliente: acc.name, motivo: "sem grupo de WhatsApp na ficha" });
        continue;
      }
      const dados = await dadosDaSemana(token, acc.id, hoje);
      if (dados.semanaAtual.spend <= 0 && dados.semanaAnterior.spend <= 0) {
        out.pulados.push({ cliente: acc.name, motivo: "sem veiculação nas duas semanas" });
        continue;
      }
      let texto: string;
      try {
        texto = await escreverRelatorio({ cliente: acc.name, gestor: acc.responsible, dados, contexto });
      } catch (e) {
        const msg = (e as Error).message;
        out.erros.push({ cliente: acc.name, erro: msg.slice(0, 200) });
        if (/limite|429/i.test(msg)) { out.parouNaIA = true; out.tentadas.pop(); out.erros.pop(); break; } // cota da IA: continua na próxima batida
        continue;
      }
      // gráfico dos 7 dias (sem hoje) já anexado — vai como imagem junto da mensagem. Se falhar, segue sem ele.
      let prints: Array<{ path: string; mime: string }> = [];
      let erroGrafico: string | null = null;
      try {
        prints = [await salvarGraficoSemana(db, ownerId, { cliente: acc.name, dias: dados.porDia ?? [], ideal: acc.cpaTarget })];
      } catch (e) {
        erroGrafico = (e as Error).message.slice(0, 200);
      }
      const extra = {
        ia_texto: texto,
        dados: { ...dados, encontrado: resumoFeito(dados.feito), fatos: fatosParaIA({ cliente: acc.name, gestor: acc.responsible, dados, contexto }), contexto, cpaIdeal: acc.cpaTarget, erroGrafico },
      };
      const base = {
        user_id: ownerId,
        ad_account_id: acc.id,
        client_name: acc.name,
        titulo,
        status: "revisao",
        tipo: "print",
        prints,
        resumo: texto,
        wa_group_id: grupo.id,
        wa_group_name: grupo.name,
      };
      // com as colunas novas (SQL de dez/2026); sem elas, grava só o básico pra não travar
      let ins = await db.from("client_feedbacks").insert({ ...base, ...extra }).select("id").single();
      if (ins.error && /ia_texto|dados|column/i.test(ins.error.message)) ins = await db.from("client_feedbacks").insert(base).select("id").single();
      if (ins.error || !ins.data) throw new Error(ins.error?.message ?? "não gravou");
      novos.push({ id: ins.data.id as string, cliente: acc.name });
      out.criados.push(acc.name);
    } catch (e) {
      out.erros.push({ cliente: acc.name, erro: (e as Error).message.slice(0, 200) });
    }
  }

  // entra em Programados (rotina = só sai no clique). Relê a lista na hora de gravar.
  if (novos.length) {
    const lista = await lerAgendados(db, ownerId);
    const quando = `${hoje}T${ROTINA_HORA_UTC}`;
    let ordem = lista.filter((a) => a.rotina).length;
    for (const n of novos) lista.push({ id: n.id, quando, cliente: n.cliente, rotina: true, ordem: ordem++ });
    await gravarAgendados(db, ownerId, lista);
  }
  out.faltam = Math.max(0, fila.length - feitosAgora);
  return out;
}
