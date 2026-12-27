// Dez/2026: tela Início (abas Hoje e Mês) — as regras de cada situação, sem React e sem Meta.
// Tudo sai da mesma carteira do Acompanhamento; aqui só se decide em que situação cada conta está.
//
// Régua do CPA (27/12/2026, vale pra Início inteira — dia, oferta e mês):
//   até o CPA ideal            = bom, dentro da meta
//   até 20% acima do ideal     = tolerável, ainda dentro da meta
//   mais de 20% acima do ideal = ruim, fora da meta
// Investimento do mês segue a regra da Speed (gasto até ontem × ideal até hoje, 2% de folga).
// Inauguração não entra em CPA nem em ritmo (só em "Sem gasto" e na oferta Geral).

import { calendarSP, cpaOf, investimentoBaixo, ritmoOf, type AccountNumbers, type Sum } from "@/lib/estrategia/calc";
import { offerStatuses, type OfferMetric, type OffersSummary } from "@/lib/offers/rule";
import { anunciaExame, type ColunaOferta } from "@/lib/offers/obrigatorias";
import { computeSpeed, type SpeedInvest } from "@/lib/meta/speed";

export const CPA_TOLERANCIA = 0.2; // 20% acima do ideal ainda é dentro da meta
export const HORA_SEM_GASTO = 10; // "Sem gasto hoje" só vira alerta com números buscados a partir das 10h

export interface ContaResumo {
  id: string;
  name: string;
  responsible: string | null;
  priority: string | null;
  cpaTarget: number | null;
  monthly: number | null;
  dailyBudget?: number | null;
  nums: AccountNumbers | null;
  offers: OffersSummary | null;
  flags: { exame?: boolean } | null;
}

export type ClasseCpa = "bom" | "toleravel" | "ruim";

const centavos = (v: number) => Math.round(v * 100);
export const tetoCpa = (ideal: number) => centavos(ideal * (1 + CPA_TOLERANCIA)) / 100;

// null = sem gasto, sem CPA ideal, ou gastou pouco e ainda não teve conversa (cedo pra julgar).
// Gastou mais que o teto sem nenhuma conversa = ruim.
export function classeCpa(s: Sum | null | undefined, ideal: number | null): ClasseCpa | null {
  const c = cpaOf(s);
  if (!s || c == null || ideal == null || ideal <= 0) return null;
  const teto = centavos(tetoCpa(ideal));
  if (c === Infinity) return centavos(s.spend) > teto ? "ruim" : null;
  const v = centavos(c);
  return v <= centavos(ideal) ? "bom" : v <= teto ? "toleravel" : "ruim";
}

// Quanto passou do ideal, em R$ (pra ordenar). Sem conversa: o que gastou além do ideal.
export function acimaDoIdeal(s: Sum | null | undefined, ideal: number | null): number | null {
  const c = cpaOf(s);
  if (c == null || ideal == null || !s) return null;
  return c === Infinity ? s.spend - ideal : c - ideal;
}

export const cpaDaConta = (l: ContaResumo, s: Sum | null | undefined): ClasseCpa | null => (l.priority === "inauguracao" ? null : classeCpa(s, l.cpaTarget));

export function orcamentoBaixo(l: ContaResumo, cal = calendarSP()): boolean {
  if (!l.nums || l.priority === "inauguracao") return false;
  return investimentoBaixo(l.dailyBudget, ritmoOf(l.monthly, l.nums.untilYesterday, cal)).baixo;
}

export type SituacaoOferta = "ativa" | "pausada" | "sem" | "nao_cobra" | "sem_leitura";
export interface OfertaDaConta {
  situacao: SituacaoOferta;
  metric: OfferMetric | null; // os 2 últimos dias fechados na hora da leitura
  classe: ClasseCpa | null;
  cara: boolean; // ativa com custo por conversa ruim (mais de 20% acima do ideal)
}

// GERAL junta GERAL + INAUGURACAO, como na aba Ofertas. "Não cobra" = sem conjunto ativo numa oferta que a conta não é
// obrigada a ter (conta que não anuncia Exame; conta em Inauguração, que só precisa da primeira coluna).
export function ofertaDaConta(l: ContaResumo, col: ColunaOferta): OfertaDaConta {
  const o = l.offers;
  if (!o) return { situacao: "sem_leitura", metric: null, classe: null, cara: false };
  const st = offerStatuses(o);
  const lista = col === "geral" ? [st.geral, st.inauguracao] : [st[col]];
  const ativa = lista.includes("ATIVO");
  const cobra = col === "geral" || (l.priority !== "inauguracao" && (col !== "exame" || anunciaExame(l.flags)));
  const m = o.metrics?.last2d;
  let metric: OfferMetric | null = null;
  if (m) {
    const partes = col === "geral" ? [m.geral, m.inauguracao] : [m[col]];
    metric = partes.reduce<OfferMetric>((a, x) => ({ spend: a.spend + (x?.spend ?? 0), results: a.results + (x?.results ?? 0) }), { spend: 0, results: 0 });
  }
  const situacao: SituacaoOferta = ativa ? "ativa" : !cobra ? "nao_cobra" : lista.includes("INATIVO") ? "pausada" : "sem";
  const classe = classeCpa(metric, l.cpaTarget);
  return { situacao, metric, classe, cara: ativa && classe === "ruim" };
}
export const ofertaFalta = (o: OfertaDaConta) => o.situacao === "pausada" || o.situacao === "sem";

// "Resolver agora": por que a conta está na lista, do mais grave pro menos grave (a primeira é a que aparece em destaque).
// Oferta e orçamento são a situação de agora: só entram quando o período é Hoje.
export type Motivo = "zero" | "cpa" | "oferta" | "orcamento";
export const ORDEM_MOTIVO: Motivo[] = ["zero", "cpa", "oferta", "orcamento"];
export function motivosDaConta(
  l: ContaResumo,
  s: Sum | null,
  op: { hoje: boolean; hora: number; ofertas: OfertaDaConta[]; cal: ReturnType<typeof calendarSP> },
): Motivo[] {
  const out: Motivo[] = [];
  if (l.nums && s) {
    if (s.spend <= 0 && (!op.hoje || op.hora >= HORA_SEM_GASTO)) out.push("zero");
    if (cpaDaConta(l, s) === "ruim") out.push("cpa");
  }
  if (op.hoje) {
    if (op.ofertas.some(ofertaFalta)) out.push("oferta");
    if (orcamentoBaixo(l, op.cal)) out.push("orcamento");
  }
  return out;
}

// Metas do mês. CPA: a régua dos 20%. Investimento: a régua da Speed.
export interface MetaDoMes {
  cpa: ClasseCpa | null; // null = sem gasto no mês, sem CPA ideal ou ainda sem conversa
  invest: SpeedInvest | null; // null = sem verba cadastrada ou dia 01 (ainda não tem "até ontem")
  cpaMes: number | null; // Infinity = gastou e não teve conversa
  cpaDiff: number | null; // R$ acima do ideal
  gasto: number | null; // até ontem
  idealHoje: number | null;
  desvio: number | null; // fração do ideal até hoje (0,05 = 5% acima)
}
export function metaDoMes(l: ContaResumo, now?: Date): MetaDoMes {
  const n = l.nums;
  if (!n || l.priority === "inauguracao") return { cpa: null, invest: null, cpaMes: null, cpaDiff: null, gasto: null, idealHoje: null, desvio: null };
  const cpaMes = cpaOf(n.month);
  const r = computeSpeed({ monthlyTarget: l.monthly, spentSoFar: n.monthSpend, spentUntilYesterday: n.untilYesterday, cpa: cpaMes, cpaTarget: l.cpaTarget }, now);
  return {
    cpa: classeCpa(n.month, l.cpaTarget),
    invest: r.day > 1 ? r.investStatus : null,
    cpaMes,
    cpaDiff: acimaDoIdeal(n.month, l.cpaTarget),
    gasto: n.untilYesterday,
    idealHoje: r.idealToday,
    desvio: r.speedDiffPct,
  };
}
export type MetaGeral = "na_meta" | "falta_cpa" | "falta_invest" | "fora_duas";
export function metaGeral(m: MetaDoMes): MetaGeral | null {
  if (!m.cpa || !m.invest) return null;
  const c = m.cpa !== "ruim";
  const i = m.invest === "ok";
  return c && i ? "na_meta" : i ? "falta_cpa" : c ? "falta_invest" : "fora_duas";
}
