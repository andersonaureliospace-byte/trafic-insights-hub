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
import { dadosDaSemana, resumoFeito, semanasFechadas, type Dia } from "./dados";
import { escreverRelatorio, fatosParaIA } from "./texto";
import { conversaDoCliente } from "./conversa";
import { salvarGraficoSemana } from "./grafico";

export const CONTEXTO_SEMANA_KEY = "feedback_contexto_semana"; // { texto, em } — tópicos que o estrategista escreve no domingo
const FALHAS_KEY = "relatorio_semanal_falhas"; // { titulo da semana, n: { conta: nº de erros } }
const MAX_FALHAS = 4;
// ordem de geração: crítica → inauguração → alta → média → baixa → sem prioridade
const PESO_PRIORIDADE: Record<string, number> = { critica: 0, inauguracao: 1, alta: 2, media: 3, baixa: 4 };
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

export function tituloDaSemana(hoje = calendarSP().today): string {
  const { atual } = semanasFechadas(hoje);
  return `${ROTINA_TITULO} · Relatório semanal ${ddmm(atual.since)} a ${ddmm(atual.until)}`;
}

// Dez/2026 (14/12): coloca em Programados (rotina = só sai no clique) todo relatório desta semana ainda não enviado
// que não está na lista. Antes isso só acontecia no fim da chamada, e uma chamada que estourava o tempo deixava os
// relatórios gerados fora da tela.
async function entrarEmProgramados(db: SupabaseClient, ownerId: string, titulo: string, hoje: string): Promise<void> {
  const { data } = await db.from("client_feedbacks").select("id, client_name, status").eq("user_id", ownerId).eq("titulo", titulo).eq("status", "revisao").limit(500);
  if (!data?.length) return;
  const lista = await lerAgendados(db, ownerId);
  const ja = new Set(lista.map((a) => a.id));
  const faltam = data.filter((r) => !ja.has(r.id as string));
  if (!faltam.length) return;
  const quando = `${hoje}T${ROTINA_HORA_UTC}`;
  let ordem = lista.filter((a) => a.rotina).length;
  for (const r of faltam) lista.push({ id: r.id as string, quando, cliente: (r.client_name as string | null) ?? null, rotina: true, ordem: ordem++ });
  await gravarAgendados(db, ownerId, lista);
}

// Dez/2026 (14/12): relatório desta semana que ficou sem o gráfico (ex.: o Storage barrou o envio) ganha a imagem
// agora, com os números do dia a dia que já ficaram salvos nele — sem pedir nada à Meta. Faz o que couber no tempo.
async function consertarGraficos(db: SupabaseClient, ownerId: string, titulo: string, ateMs: number): Promise<void> {
  const { data } = await db.from("client_feedbacks").select("id, client_name, prints, dados").eq("user_id", ownerId).eq("titulo", titulo).eq("status", "revisao").limit(500);
  for (const r of data ?? []) {
    if (Date.now() > ateMs) break;
    if (Array.isArray(r.prints) && r.prints.length) continue;
    const d = r.dados as { porDia?: Dia[]; cpaIdeal?: number | null; semanaAtual?: { conv: number; spend: number } } | null;
    if (!d?.porDia?.length) continue;
    try {
      const img = await salvarGraficoSemana(db, ownerId, { cliente: (r.client_name as string) ?? "", dias: d.porDia, ideal: d.cpaIdeal ?? null, totais: d.semanaAtual });
      await db.from("client_feedbacks").update({ prints: [img], dados: { ...d, erroGrafico: null } }).eq("id", r.id).eq("user_id", ownerId);
    } catch {
      /* fica pra próxima */
    }
  }
}

export interface GerarRelatoriosResultado {
  criados: string[];
  pulados: Array<{ cliente: string; motivo: string }>;
  erros: Array<{ cliente: string; erro: string }>;
  faltam: number; // contas ainda sem relatório (pra continuar em outra chamada)
  tentadas: string[]; // contas tentadas nesta chamada (criadas, puladas ou com erro)
  parouNaIA?: boolean;
  parouNaMeta?: boolean; // a Meta limitou as chamadas: para e continua na próxima batida (não queima a fila toda)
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
  await entrarEmProgramados(db, ownerId, titulo, hoje); // conserta os que ficaram de fora (ex.: chamada que estourou o tempo)
  await consertarGraficos(db, ownerId, titulo, opts.deadlineMs - 30_000); // relatório que ficou sem imagem ganha a dele
  const { data: ja } = await db.from("client_feedbacks").select("ad_account_id").eq("user_id", ownerId).eq("titulo", titulo).limit(1000);
  const feitas = new Set((ja ?? []).map((r) => String(r.ad_account_id).replace(/^act_/, "")));
  const pular = new Set(opts.pular ?? []);

  // dez/2026 (14/12): conta que deu erro na Meta vai pro fim da fila nas próximas batidas; com 4 erros na semana, desiste
  const { data: falhasRow } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", ownerId).eq("pref_key", FALHAS_KEY).maybeSingle();
  const fv = falhasRow?.pref_value as { titulo?: string; n?: Record<string, number> } | null;
  const falhas: Record<string, number> = fv?.titulo === titulo ? { ...(fv.n ?? {}) } : {};
  const falhasAntes = JSON.stringify(falhas);
  // dez/2026: gera da conta mais crítica pra mais leve (se a rodada parar no meio, as importantes já saíram)
  const peso = (p?: string | null) => (p ? (PESO_PRIORIDADE[p] ?? 5) : 6);
  const fila = carteira
    .filter((a) => !feitas.has(a.id) && !pular.has(a.id))
    .filter((a) => {
      if ((falhas[a.id] ?? 0) < MAX_FALHAS) return true;
      out.pulados.push({ cliente: a.name, motivo: `a Meta deu erro ${MAX_FALHAS} vezes; gere pelo botão da aba Feedback` });
      return false;
    })
    .sort((x, y) => (falhas[x.id] ?? 0) - (falhas[y.id] ?? 0) || peso(x.priority) - peso(y.priority) || x.name.localeCompare(y.name, "pt-BR"));

  // contexto da semana (só vale se foi escrito nos últimos 8 dias)
  const { data: ctxRow } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", ownerId).eq("pref_key", CONTEXTO_SEMANA_KEY).maybeSingle();
  const ctx = ctxRow?.pref_value as { texto?: string; em?: string } | null;
  const contexto = ctx?.texto && ctx.em && Date.now() - Date.parse(ctx.em) < 8 * 86_400_000 ? ctx.texto : null;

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
      const conversa = await conversaDoCliente(db, ownerId, acc.id); // dez/2026: resumo da conversa + como chamar + nota
      let texto: string;
      try {
        texto = await escreverRelatorio({ cliente: acc.name, gestor: acc.responsible, dados, contexto, conversa });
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
        if (!dados.porDia) throw new Error("a Meta não devolveu o dia a dia");
        prints = [await salvarGraficoSemana(db, ownerId, { cliente: acc.name, dias: dados.porDia, ideal: acc.cpaTarget, totais: dados.semanaAtual })];
      } catch (e) {
        erroGrafico = (e as Error).message.slice(0, 200);
      }
      const extra = {
        ia_texto: texto,
        dados: { ...dados, encontrado: resumoFeito(dados.feito), fatos: fatosParaIA({ cliente: acc.name, gestor: acc.responsible, dados, contexto, conversa }), contexto, conversa, cpaIdeal: acc.cpaTarget, erroGrafico },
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
      await entrarEmProgramados(db, ownerId, titulo, hoje); // na hora: se a chamada estourar o tempo depois, ele já está lá
      out.criados.push(acc.name);
    } catch (e) {
      const msg = (e as Error).message;
      // limite de chamadas da Meta: não é culpa da conta — para aqui e ela entra de novo na próxima batida
      if (/limitou as chamadas|request limit|\b(17|613|80004)\b/i.test(msg)) { out.parouNaMeta = true; out.tentadas.pop(); break; }
      out.erros.push({ cliente: acc.name, erro: msg.slice(0, 200) });
      falhas[acc.id] = (falhas[acc.id] ?? 0) + 1;
    }
  }
  if (JSON.stringify(falhas) !== falhasAntes) {
    await db.from("user_ui_prefs").upsert({ user_id: ownerId, pref_key: FALHAS_KEY, pref_value: { titulo, n: falhas } }, { onConflict: "user_id,pref_key" });
  }

  out.faltam = Math.max(0, fila.length - feitosAgora);
  return out;
}
