// Dez/2026: Demandas aos gestores — o que foi pedido no WhatsApp (Avisar gestores / Ofertas → Avisar gestor) vira uma
// demanda com um ALVO que a API da Meta confere:
//   • invest_baixo  — investimento do mês abaixo da meta: o orçamento diário ligado tem que estar >= o valor de hoje do plano
//   • invest_diario — orçamento do dia abaixo do ritmo médio: orçamento diário >= ritmo médio (verba ÷ dias do mês)
//   • invest_acima  — investimento acima da meta: orçamento diário <= o valor por dia pra fechar o mês
//   • oferta        — oferta sem criativo: cada oferta pedida com pelo menos um anúncio ativo (ou em revisão)
//   • cpa           — CPA alto: concluída quando o gestor mexeu na conta depois do aviso (histórico da Meta)
// Conferência: botão "Conferir" da aba Demandas e, todo dia por volta das 16h, pelas Auditorias.
// Tabela: estr_demandas_gestor (supabase/migrations/0064_demandas_gestores.sql).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccountsInsights } from "@/lib/meta/insights";
import { metaGetAll } from "@/lib/meta/client";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isVaga } from "@/lib/meta/shared";
import { offerKindOf, suggestOfferKind } from "@/lib/offers/rule";
import { isRelevantActivity } from "@/lib/estrategia/activities";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText } from "@/lib/whatsapp/client";

export type TipoDemanda = "invest_baixo" | "invest_diario" | "invest_acima" | "oferta" | "cpa";
export const TIPO_LABEL: Record<TipoDemanda, string> = {
  invest_baixo: "Investimento mensal baixo",
  invest_diario: "Investimento diário baixo",
  invest_acima: "Investimento acima da meta",
  oferta: "Oferta sem criativo",
  cpa: "CPA alto",
};
export type OfertaKind = "geral" | "promo" | "exame" | "inauguracao";
export interface Alvo {
  orcamento_min?: number;
  orcamento_max?: number;
  ofertas?: OfertaKind[];
  desde?: string; // ISO — CPA: alteração do gestor depois disso
}
export interface Demanda {
  id: string;
  ad_account_id: string;
  client_name: string | null;
  responsavel: string | null;
  tipo: TipoDemanda;
  titulo: string;
  alvo: Alvo;
  status: "aberta" | "concluida" | "cancelada";
  resultado: string | null;
  conferido_em: string | null;
  concluido_em: string | null;
  concluido_por: string | null;
  created_at: string;
  updated_at: string;
}
export const DEMANDA_COLS = "id, ad_account_id, client_name, responsavel, tipo, titulo, alvo, status, resultado, conferido_em, concluido_em, concluido_por, created_at, updated_at";
export const TIPOS: TipoDemanda[] = ["invest_baixo", "invest_diario", "invest_acima", "oferta", "cpa"];
const OFERTA_LABEL: Record<OfertaKind, string> = { geral: "GERAL", promo: "PROMO", exame: "EXAME", inauguracao: "INAUGURAÇÃO" };

const norm = (id: string) => String(id).replace(/^act_/, "").trim();
const brl0 = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Math.round(v));

export interface NovaDemanda {
  ad_account_id: string;
  client_name?: string | null;
  responsavel?: string | null;
  tipo: TipoDemanda;
  titulo: string;
  alvo: Alvo;
}

// Cria as demandas; se já houver uma ABERTA da mesma conta e tipo, atualiza o pedido (o aviso mais novo vale).
export async function criarDemandas(db: SupabaseClient, ownerId: string, itens: NovaDemanda[]): Promise<number> {
  const validos = itens.filter((x) => x && TIPOS.includes(x.tipo) && /^\d+$/.test(norm(x.ad_account_id)));
  if (!validos.length) return 0;
  const { data: abertas, error } = await db.from("estr_demandas_gestor").select("id, ad_account_id, tipo").eq("user_id", ownerId).eq("status", "aberta");
  if (error) throw new Error(/estr_demandas_gestor/.test(error.message) ? "Rode o SQL supabase/migrations/0064_demandas_gestores.sql no Supabase." : error.message);
  const chave = (a: string, t: string) => `${norm(a)}|${t}`;
  const existe = new Map((abertas ?? []).map((r) => [chave(r.ad_account_id as string, r.tipo as string), r.id as string]));
  const agora = new Date().toISOString();
  let n = 0;
  for (const x of validos) {
    const row = { ad_account_id: norm(x.ad_account_id), client_name: x.client_name ?? null, responsavel: x.responsavel ?? null, tipo: x.tipo, titulo: x.titulo, alvo: x.alvo, resultado: null, updated_at: agora };
    const id = existe.get(chave(x.ad_account_id, x.tipo));
    const r = id
      ? await db.from("estr_demandas_gestor").update(row).eq("id", id).eq("user_id", ownerId)
      : await db.from("estr_demandas_gestor").insert({ ...row, user_id: ownerId });
    if (!r.error) n++;
  }
  return n;
}

// ---------- conferência ----------

type AdRow = { effective_status?: string; adset?: { name?: string }; campaign?: { name?: string; objective?: string } };
const VIVO = new Set(["ACTIVE", "PENDING_REVIEW", "IN_PROCESS", "PREAPPROVED"]); // em revisão conta: o gestor já ativou

async function ofertasAtivas(token: string, accountId: string): Promise<Set<OfertaKind>> {
  const rows = await metaGetAll<AdRow>(token, `/act_${accountId}/ads`, {
    fields: "effective_status,adset{name},campaign{name,objective}",
    filtering: JSON.stringify([{ field: "effective_status", operator: "IN", value: [...VIVO] }]),
    limit: "500",
  }, 10);
  const out = new Set<OfertaKind>();
  for (const r of rows) {
    if (!VIVO.has(r.effective_status ?? "")) continue;
    const adset = r.adset?.name ?? "";
    const camp = r.campaign?.name ?? "";
    if (isJobCampaign(adset) || isJobCampaign(camp)) continue;
    const oficial = offerKindOf(adset) as OfertaKind | null;
    if (!oficial && (isVaga(adset) || isVaga(camp) || (r.campaign?.objective && EXCLUDED_OBJECTIVES.has(r.campaign.objective)))) continue;
    out.add(oficial ?? (suggestOfferKind(adset) as OfertaKind));
  }
  return out;
}

type Act = { event_type?: string; event_time?: string; actor_name?: string; application_name?: string };
async function alteracoesDoGestor(token: string, accountId: string, desde: string): Promise<number> {
  const since = Math.floor(Date.parse(desde) / 1000);
  const rows = await metaGetAll<Act>(token, `/act_${accountId}/activities`, {
    fields: "event_type,event_time,actor_name,application_name",
    since: String(since),
    limit: "200",
  }, 3);
  return rows.filter((r) => {
    const t = r.event_type ?? "";
    if (!t || !isRelevantActivity(t)) return false;
    if (/^speed$/i.test(r.application_name ?? "") || (r.actor_name ?? "") === "Meta") return false; // Hub e Meta não contam
    return !r.event_time || Date.parse(r.event_time) >= since * 1000;
  }).length;
}

export interface Conferencia {
  conferidas: number;
  concluidas: Array<{ id: string; conta: string; responsavel: string | null; tipo: TipoDemanda }>;
  erros: string[];
  faltam: number;
}

// Confere as demandas abertas (todas ou só ids). Para quando o tempo acaba; "faltam" diz quantas ficaram pra próxima.
export async function conferirDemandas(db: SupabaseClient, ownerId: string, token: string, opts: { ids?: string[]; deadlineMs: number }): Promise<Conferencia> {
  let q = db.from("estr_demandas_gestor").select(DEMANDA_COLS).eq("user_id", ownerId).eq("status", "aberta").order("conferido_em", { ascending: true, nullsFirst: true });
  if (opts.ids?.length) q = q.in("id", opts.ids);
  const { data, error } = await q.limit(300);
  if (error) throw new Error(/estr_demandas_gestor/.test(error.message) ? "Rode o SQL supabase/migrations/0064_demandas_gestores.sql no Supabase." : error.message);
  const lista = (data ?? []) as Demanda[];
  const out: Conferencia = { conferidas: 0, concluidas: [], erros: [], faltam: 0 };

  // por conta: o orçamento sai num pedido só pra várias contas
  const porConta = new Map<string, Demanda[]>();
  for (const d of lista) porConta.set(d.ad_account_id, [...(porConta.get(d.ad_account_id) ?? []), d]);
  const contas = [...porConta.keys()];
  let i = 0;
  while (i < contas.length) {
    if (Date.now() > opts.deadlineMs) break;
    const lote = contas.slice(i, i + 8);
    i += lote.length;
    const precisaOrc = lote.filter((c) => porConta.get(c)!.some((d) => d.tipo.startsWith("invest")));
    let orc: Record<string, { daily_budget?: number; budget_failed?: boolean }> = {};
    if (precisaOrc.length) {
      try {
        orc = (await getAccountsInsights(token, precisaOrc.map((c) => `act_${c}`), "today")) as typeof orc;
      } catch (e) {
        out.erros.push(`Orçamento: ${(e as Error).message.slice(0, 120)}`);
      }
    }
    await Promise.all(
      lote.map(async (conta) => {
        const ds = porConta.get(conta)!;
        let ativas: Set<OfertaKind> | null = null;
        for (const d of ds) {
          let ok = false;
          let resultado = "";
          try {
            if (d.tipo.startsWith("invest")) {
              const x = orc[`act_${conta}`];
              if (!x || x.budget_failed || typeof x.daily_budget !== "number") throw new Error("não deu pra ler o orçamento agora");
              const atual = x.daily_budget;
              if (d.tipo === "invest_acima") {
                const max = Number(d.alvo.orcamento_max ?? 0);
                ok = atual <= max + 1;
                resultado = ok ? `Orçamento em ${brl0(atual)}/dia (pedido: até ${brl0(max)})` : `Orçamento em ${brl0(atual)}/dia · falta baixar ${brl0(atual - max)}`;
              } else {
                const min = Number(d.alvo.orcamento_min ?? 0);
                ok = atual >= min - 1;
                resultado = ok ? `Orçamento em ${brl0(atual)}/dia (pedido: ${brl0(min)})` : `Orçamento em ${brl0(atual)}/dia · falta subir ${brl0(min - atual)}`;
              }
            } else if (d.tipo === "oferta") {
              ativas = ativas ?? (await ofertasAtivas(token, conta));
              const pedidas = d.alvo.ofertas ?? [];
              // GERAL e INAUGURAÇÃO são a mesma coluna da aba Ofertas: uma cobre a outra
              const tem = (k: OfertaKind) => ativas!.has(k) || (k === "geral" && ativas!.has("inauguracao")) || (k === "inauguracao" && ativas!.has("geral"));
              const faltando = pedidas.filter((k) => !tem(k));
              ok = pedidas.length > 0 && faltando.length === 0;
              resultado = ok ? `Ativas: ${pedidas.map((k) => OFERTA_LABEL[k]).join(", ")}` : `Ainda sem criativo ativo: ${faltando.map((k) => OFERTA_LABEL[k]).join(", ")}`;
            } else if (d.tipo === "cpa") {
              const n = await alteracoesDoGestor(token, conta, d.alvo.desde ?? d.created_at);
              ok = n > 0;
              resultado = ok ? `${n} alteração(ões) do gestor depois do aviso` : "Nenhuma alteração do gestor depois do aviso";
            }
          } catch (e) {
            resultado = `Não deu pra conferir: ${(e as Error).message.slice(0, 120)}`;
            out.erros.push(`${d.client_name ?? conta}: ${(e as Error).message.slice(0, 120)}`);
          }
          const agora = new Date().toISOString();
          await db
            .from("estr_demandas_gestor")
            .update(ok ? { status: "concluida", resultado, conferido_em: agora, concluido_em: agora, concluido_por: "api", updated_at: agora } : { resultado, conferido_em: agora, updated_at: agora })
            .eq("id", d.id)
            .eq("user_id", ownerId);
          out.conferidas++;
          if (ok) out.concluidas.push({ id: d.id, conta: d.client_name ?? conta, responsavel: d.responsavel, tipo: d.tipo });
        }
      }),
    );
  }
  out.faltam = contas.slice(i).reduce((s, c) => s + (porConta.get(c)?.length ?? 0), 0);
  return out;
}

// Resumo da conferência automática (16h) no SEU WhatsApp: o que o gestor já fez e o que continua aberto.
// completo = rodada das 16h (manda mesmo sem nada concluído); na das 16h15 só avisa se concluiu algo.
export async function avisoDemandas(db: SupabaseClient, ownerId: string, myWhatsapp: string | null, r: Conferencia, completo: boolean): Promise<string | null> {
  if (!myWhatsapp || (!completo && !r.concluidas.length)) return null;
  const { data } = await db.from("estr_demandas_gestor").select("client_name, ad_account_id, responsavel, titulo, resultado").eq("user_id", ownerId).eq("status", "aberta").limit(200);
  const abertas = data ?? [];
  if (!r.concluidas.length && !abertas.length) return null;
  const meu = myWhatsapp.replace(/\D/g, "").startsWith("55") ? myWhatsapp.replace(/\D/g, "") : `55${myWhatsapp.replace(/\D/g, "")}`;
  const linhas: string[] = ["📋 *Demandas dos gestores (conferência das 16h)*"];
  if (r.concluidas.length) {
    linhas.push("", `✅ *Feitas (${r.concluidas.length})*`);
    for (const c of r.concluidas) linhas.push(`• ${c.conta}${c.responsavel ? ` (${c.responsavel})` : ""}: ${TIPO_LABEL[c.tipo]}`);
  }
  if (abertas.length) {
    linhas.push("", `⏳ *Ainda abertas (${abertas.length})*`);
    for (const a of abertas) linhas.push(`• ${a.client_name ?? a.ad_account_id}${a.responsavel ? ` (${a.responsavel})` : ""}: ${a.resultado ?? a.titulo}`);
  }
  const inst = await requireWhatsappInstance(db as never, ownerId);
  const txt = linhas.join("\n");
  for (let i = 0; i < txt.length; i += 3500) await sendText({ api_url: inst.api_url, token: inst.token }, meu, txt.slice(i, i + 3500));
  return null;
}
