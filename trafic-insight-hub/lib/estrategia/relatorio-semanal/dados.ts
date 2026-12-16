// Dez/2026: Relatório semanal (feedback de segunda) — os NÚMEROS de cada conta, buscados na Meta.
//   • conversas e custo por conversa da semana fechada (seg a dom) × a semana anterior, no total e por oferta
//     (GERAL / PROMO / EXAME / INAUGURACAO, pela nomenclatura do conjunto; nome fora da regra usa a sugestão);
//   • o que o GESTOR fez na semana (histórico de alterações da Meta): conjuntos e anúncios novos, liga/desliga,
//     orçamento, público e criativo. Mudanças do próprio Hub (app "speed") e da Meta ficam de fora.
// Mesmas exclusões da aba Ofertas: [VAGA] sempre; tráfego/alcance/seguidores só quando o conjunto não tem o tipo no nome.
// São 3 pedidos leves (2 semanas por semana, 7 dias dia a dia, histórico de alterações).

import { metaGetAll } from "@/lib/meta/client";
import { addDaysYmd } from "@/lib/meta/daily-range";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isMessagingConversationType, isNonLeadResultType, isVaga, leadResultOf } from "@/lib/meta/shared";
import { offerKindOf, suggestOfferKind } from "@/lib/offers/rule";
import { isRelevantActivity } from "@/lib/estrategia/activities";

export type Kind = "geral" | "promo" | "exame" | "inauguracao";
export const KINDS: Kind[] = ["geral", "promo", "exame", "inauguracao"];
export interface Bloco { spend: number; conv: number }
export interface Periodo { since: string; until: string }
export interface Feito {
  conjuntosNovos: Record<Kind, number>;
  anunciosNovos: number;
  pausados: number;
  ativados: number;
  orcamento: number;
  publico: number;
  criativos: number;
  total: number;
}
export interface Dia { date: string; spend: number; conv: number }
export interface SemanaDados {
  porDia?: Dia[]; // os 7 dias da semana fechada (pro gráfico do relatório)
  atual: Periodo;
  anterior: Periodo;
  semanaAtual: Bloco & { porOferta: Record<Kind, Bloco> };
  semanaAnterior: Bloco & { porOferta: Record<Kind, Bloco> };
  feito: Feito | null; // null = não deu pra ler o histórico
}

const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);
const vazio = (): Bloco & { porOferta: Record<Kind, Bloco> } => ({ spend: 0, conv: 0, porOferta: Object.fromEntries(KINDS.map((k) => [k, { spend: 0, conv: 0 }])) as Record<Kind, Bloco> });
export const kindOfName = (name: string): Kind => (offerKindOf(name) as Kind | null) ?? suggestOfferKind(name);

function foraDasOfertas(adsetName?: string, campaignName?: string, objective?: string): boolean {
  if (isJobCampaign(adsetName) || isJobCampaign(campaignName)) return true;
  if (offerKindOf(adsetName ?? "")) return false;
  return isVaga(adsetName) || isVaga(campaignName) || (!!objective && EXCLUDED_OBJECTIVES.has(objective));
}

// Semana fechada mais recente (segunda a domingo) antes de hoje, e a anterior a ela.
export function semanasFechadas(hoje: string): { atual: Periodo; anterior: Periodo } {
  const wd = new Date(`${hoje}T12:00:00Z`).getUTCDay(); // 0 = domingo
  const ultimoDomingo = addDaysYmd(hoje, -(wd === 0 ? 7 : wd));
  const atual = { since: addDaysYmd(ultimoDomingo, -6), until: ultimoDomingo };
  const anterior = { since: addDaysYmd(atual.since, -7), until: addDaysYmd(atual.since, -1) };
  return { atual, anterior };
}

type Ins = {
  date_start?: string;
  adset_name?: string;
  campaign_name?: string;
  objective?: string;
  spend?: string;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  actions?: Array<{ action_type?: string; value?: string }>;
};

// Uma linha de insights → gasto, conversas válidas e oferta (null = fora das ofertas).
function lerLinha(r: Ins): { spend: number; conv: number; k: Kind } | null {
  const res = leadResultOf(r.results, r.actions);
  // Dez/2026 (16/12): Tráfego pro WhatsApp (resultado = conversas) conta mesmo sem o tipo no nome do conjunto;
  // Tráfego pro perfil/site continua fora.
  const conversa = isMessagingConversationType(res.type);
  if (foraDasOfertas(r.adset_name, r.campaign_name, conversa ? undefined : r.objective)) return null;
  const spend = Number(r.spend) || 0;
  const valido = isMessagingConversationType(res.type) || (!isVaga(r.campaign_name) && !(r.objective && EXCLUDED_OBJECTIVES.has(r.objective)) && !isNonLeadResultType(res.type));
  return { spend, conv: valido ? Math.max(0, res.value ?? 0) : 0, k: kindOfName(r.adset_name ?? "") };
}

// Dez/2026 (14/12): o pedido dia a dia das 2 semanas juntas era pesado demais e a Meta devolvia "Service temporarily
// unavailable" nas contas grandes. Agora são 2 pedidos leves em paralelo: as 2 semanas somadas por semana
// (time_increment 7, como era antes) e só os 7 dias da semana fechada dia a dia, pro gráfico.
async function numeros(token: string, accountId: string, atual: Periodo, anterior: Periodo) {
  const base = { fields: "adset_name,campaign_name,objective,spend,results,actions", level: "adset", use_unified_attribution_setting: "true", limit: "500" };
  const [semanas, diario] = await Promise.all([
    metaGetAll<Ins>(token, `/${act(accountId)}/insights`, { ...base, time_range: JSON.stringify({ since: anterior.since, until: atual.until }), time_increment: "7" }, 10),
    metaGetAll<Ins>(token, `/${act(accountId)}/insights`, { ...base, time_range: JSON.stringify(atual), time_increment: "1" }, 10).catch(() => null), // sem o gráfico não trava o relatório
  ]);
  const a = vazio();
  const p = vazio();
  for (const r of semanas) {
    const l = lerLinha(r);
    if (!l) continue;
    const alvo = r.date_start && r.date_start >= atual.since ? a : p;
    alvo.spend += l.spend;
    alvo.conv += l.conv;
    alvo.porOferta[l.k].spend += l.spend;
    alvo.porOferta[l.k].conv += l.conv;
  }
  let porDia: Dia[] | undefined;
  if (diario) {
    const dias = new Map<string, Dia>();
    for (let d = atual.since; d <= atual.until; d = addDaysYmd(d, 1)) dias.set(d, { date: d, spend: 0, conv: 0 });
    for (const r of diario) {
      const l = lerLinha(r);
      const dia = r.date_start ? dias.get(r.date_start) : undefined;
      if (!l || !dia) continue;
      dia.spend += l.spend;
      dia.conv += l.conv;
    }
    porDia = [...dias.values()];
  }
  return { a, p, porDia };
}

type Act = { event_type?: string; event_time?: string; object_name?: string; actor_name?: string; application_name?: string; extra_data?: string };
const SKIP = /billing|funding|payment|spend_limit|account_spending_limit|charge|receipt|invoice/i;

// Brasília é UTC-3 o ano todo: dia D 00:00 em Brasília = D 03:00 UTC
const epochBrt = (ymd: string) => Math.floor(Date.parse(`${ymd}T03:00:00.000Z`) / 1000);

async function oQueFoiFeito(token: string, accountId: string, semana: Periodo): Promise<Feito> {
  const rows = await metaGetAll<Act>(token, `/${act(accountId)}/activities`, {
    fields: "event_type,event_time,object_name,actor_name,application_name,extra_data",
    since: String(epochBrt(semana.since)),
    until: String(epochBrt(addDaysYmd(semana.until, 1))),
    limit: "500",
  }, 12);
  const f: Feito = { conjuntosNovos: { geral: 0, promo: 0, exame: 0, inauguracao: 0 }, anunciosNovos: 0, pausados: 0, ativados: 0, orcamento: 0, publico: 0, criativos: 0, total: 0 };
  for (const r of rows) {
    const t = r.event_type ?? "";
    if (!t || SKIP.test(t) || !isRelevantActivity(t)) continue;
    if (/^speed$/i.test(r.application_name ?? "") || (r.actor_name ?? "") === "Meta") continue; // Hub e Meta não contam
    if (isJobCampaign(r.object_name)) continue;
    let novo = "";
    if (/run_status/.test(t)) {
      try { novo = String((JSON.parse(r.extra_data ?? "{}") as { new_value?: unknown }).new_value ?? "").toLowerCase(); } catch { /* sem detalhe */ }
      if (/pending|process|review|revis/.test(novo)) continue; // estado intermediário da Meta, não é decisão do gestor
    }
    f.total++;
    if (/create_(ad_set|adgroup)/.test(t)) f.conjuntosNovos[kindOfName(r.object_name ?? "")]++;
    else if (/^create_ad/.test(t)) f.anunciosNovos++;
    else if (/run_status/.test(t)) {
      if (/activ|ativ|^1$/.test(novo) && !/inactiv|inativ|desativ/.test(novo)) f.ativados++;
      else f.pausados++;
    } else if (/budget|spend_cap|bid/.test(t)) f.orcamento++;
    else if (/target/.test(t)) f.publico++;
    else if (/creative/.test(t)) f.criativos++;
  }
  return f;
}

export async function dadosDaSemana(token: string, accountId: string, hoje: string): Promise<SemanaDados> {
  const { atual, anterior } = semanasFechadas(hoje);
  const [{ a, p, porDia }, feito] = await Promise.all([
    numeros(token, accountId, atual, anterior),
    oQueFoiFeito(token, accountId, atual).catch(() => null),
  ]);
  return { porDia, atual, anterior, semanaAtual: a, semanaAnterior: p, feito };
}

// "O que o Hub encontrou" — linha curta pra conferência na tela (não vai pro cliente).
export function resumoFeito(f: Feito | null): string {
  if (!f) return "Não deu pra ler o histórico de alterações da Meta.";
  if (!f.total) return "Nenhuma alteração do gestor na semana.";
  const cj = KINDS.filter((k) => f.conjuntosNovos[k]).map((k) => `${f.conjuntosNovos[k]} ${k === "geral" ? "Geral" : k === "promo" ? "Promo" : k === "exame" ? "Exame" : "Inauguração"}`);
  const partes = [
    cj.length ? `conjuntos novos: ${cj.join(", ")}` : "",
    f.anunciosNovos ? `${f.anunciosNovos} anúncio(s) novo(s)` : "",
    f.pausados ? `${f.pausados} pausa(s)` : "",
    f.ativados ? `${f.ativados} ativação(ões)` : "",
    f.orcamento ? `${f.orcamento} ajuste(s) de orçamento` : "",
    f.publico ? `${f.publico} ajuste(s) de público` : "",
    f.criativos ? `${f.criativos} troca(s) de criativo` : "",
  ].filter(Boolean);
  return partes.join(" · ");
}
