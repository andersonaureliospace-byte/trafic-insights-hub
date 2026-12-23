// Dez/2026: tela Início (resumo da carteira) — as regras de cada tipo de situação, sem React e sem Meta.
// Tudo sai da mesma carteira do Acompanhamento; aqui só se decide em quais tipos cada conta entra.
// As réguas são as mesmas da aba Alertas: CPA alto = mais de R$ 5 acima do ideal; mês atrasado/adiantado = R$ 100 ou mais
// de diferença do previsto até ontem; orçamento baixo = menos de 60% do ritmo médio. Inauguração não entra em CPA nem em
// ritmo (só em "Sem gasto hoje").

import { calendarSP, cpaOf, investimentoBaixo, ritmoOf, type Sum } from "@/lib/estrategia/calc";
import { offerStatuses, type OfferMetric, type OffersSummary } from "@/lib/offers/rule";
import { anunciaExame, type ColunaOferta } from "@/lib/offers/obrigatorias";
import type { AccountNumbers } from "@/lib/estrategia/calc";
import { computeSpeed, type SpeedCpa, type SpeedInvest } from "@/lib/meta/speed";

export const CPA_ALTO = 5; // R$ acima do ideal
export const MES_FAIXA = 100; // R$ de diferença até ontem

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

export type TipoConta =
  | "cpa_hoje"
  | "cpa_ontem"
  | "cpa_u3"
  | "cpa_pouco"
  | "cpa_ok"
  | "cpa_sem"
  | "inv_atrasada"
  | "inv_adiantada"
  | "inv_ok"
  | "inv_baixo"
  | "inv_zero";

// Quanto passou do ideal. Gastou sem nenhuma conversa: conta o que gastou além do ideal (regra dos Alertas).
// null = sem gasto ou sem CPA ideal.
export function acimaDoIdeal(s: Sum | null | undefined, ideal: number | null): number | null {
  const c = cpaOf(s);
  if (c == null || ideal == null || !s) return null;
  return c === Infinity ? s.spend - ideal : c - ideal;
}

export function tiposDaConta(l: ContaResumo, cal = calendarSP()): Set<TipoConta> {
  const out = new Set<TipoConta>();
  const n = l.nums;
  if (!n) return out;
  if (n.todaySpend <= 0) out.add("inv_zero");
  if (l.priority === "inauguracao") return out;

  const alto = (s: Sum) => (acimaDoIdeal(s, l.cpaTarget) ?? -Infinity) > CPA_ALTO;
  if (alto(n.periods.h)) out.add("cpa_hoje");
  if (alto(n.periods.o)) out.add("cpa_ontem");
  if (alto(n.periods.u3)) out.add("cpa_u3");
  if (!out.has("cpa_hoje") && l.cpaTarget != null) {
    const c = cpaOf(n.periods.h);
    if (c === Infinity) out.add("cpa_sem");
    else if (c != null) out.add(c > l.cpaTarget ? "cpa_pouco" : "cpa_ok");
  }

  const r = ritmoOf(l.monthly, n.untilYesterday, cal);
  if (r.gap != null) out.add(r.gap >= MES_FAIXA ? "inv_atrasada" : r.gap <= -MES_FAIXA ? "inv_adiantada" : "inv_ok");
  if (investimentoBaixo(l.dailyBudget, r).baixo) out.add("inv_baixo");
  return out;
}

export type SituacaoOferta = "ativa" | "pausada" | "sem" | "nao_cobra" | "sem_leitura";
export interface OfertaDaConta {
  situacao: SituacaoOferta;
  metric: OfferMetric | null; // os 2 últimos dias fechados na hora da leitura
  alto: boolean; // ativa com custo por conversa mais de R$ 5 acima do ideal
}

// GERAL junta GERAL + INAUGURACAO, como na aba Ofertas. "Não cobra" = sem conjunto ativo numa oferta que a conta não é
// obrigada a ter (conta que não anuncia Exame; conta em Inauguração, que só precisa da primeira coluna).
export function ofertaDaConta(l: ContaResumo, col: ColunaOferta): OfertaDaConta {
  const o = l.offers;
  if (!o) return { situacao: "sem_leitura", metric: null, alto: false };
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
  return { situacao, metric, alto: ativa && (acimaDoIdeal(metric, l.cpaTarget) ?? -Infinity) > CPA_ALTO };
}

// Metas do mês: a régua da Speed (lib/meta/speed.ts), a mesma que conta na bonificação dos gestores.
// CPA do mês: até o ideal = ok; até R$ 1,20 acima = aceitável; mais que isso = acima. Investimento: gasto até ontem contra
// o ideal até hoje, com 2% de folga. Conta na meta = investimento ok + CPA ok ou aceitável.
export interface MetaDoMes {
  cpa: SpeedCpa | null; // null = sem gasto no mês ou sem CPA ideal
  invest: SpeedInvest | null; // null = sem verba cadastrada ou dia 01 (ainda não tem "até ontem")
  cpaMes: number | null; // Infinity = gastou e não teve conversa
  cpaDiff: number | null;
  gasto: number | null; // até ontem
  idealHoje: number | null;
  desvio: number | null; // fração do ideal até hoje (0,05 = 5% acima)
}
export function metaDoMes(l: ContaResumo, now?: Date): MetaDoMes {
  const n = l.nums;
  if (!n || l.priority === "inauguracao") return { cpa: null, invest: null, cpaMes: null, cpaDiff: null, gasto: null, idealHoje: null, desvio: null };
  const cpaMes = cpaOf(n.month);
  const r = computeSpeed({ monthlyTarget: l.monthly, spentSoFar: n.monthSpend, spentUntilYesterday: n.untilYesterday, cpa: cpaMes, cpaTarget: l.cpaTarget }, now);
  return { cpa: r.cpaStatus, invest: r.day > 1 ? r.investStatus : null, cpaMes, cpaDiff: r.cpaDiff, gasto: n.untilYesterday, idealHoje: r.idealToday, desvio: r.speedDiffPct };
}
export type MetaGeral = "na_meta" | "falta_cpa" | "falta_invest" | "fora_duas";
export function metaGeral(m: MetaDoMes): MetaGeral | null {
  if (!m.cpa || !m.invest) return null;
  const c = m.cpa !== "high";
  const i = m.invest === "ok";
  return c && i ? "na_meta" : i ? "falta_cpa" : c ? "falta_invest" : "fora_duas";
}
