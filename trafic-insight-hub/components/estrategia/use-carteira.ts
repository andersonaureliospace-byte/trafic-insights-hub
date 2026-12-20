"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DailyCpaPoint } from "@/lib/meta/daily-cpa";
import type { OffersSummary } from "@/lib/offers/rule";
import { calendarSP, numbersFrom, type AccountNumbers } from "@/lib/estrategia/calc";

// Etapa 238: carteira do Hub estratégico — clientes (Supabase) + números do mês (backup diário + hoje ao vivo) + ofertas
// (retrato guardado). Uma busca só, compartilhada pelas abas Acompanhamento e Alertas.

export interface Cliente {
  id: string; // id da conta sem "act_"
  rawId: string; // como está gravado
  name: string;
  responsible: string | null;
  cpaTarget: number | null;
  monthly: number | null;
  priority: string | null;
  active: boolean;
  archived: boolean;
  selected: boolean; // está nas "Contas exibidas"
  clientSince: string | null;
  whatsapp: string | null;
  whatsapp2: string | null; // nov/2026: segundo WhatsApp (opcional)
  comoChamar?: string | null; // dez/2026: como chamar no relatório semanal (SQL 0067)
  notaRelacionamento?: string | null; // dez/2026: nota pra IA do relatório (não vai pro cliente)
  waGroup: string | null; // Etapa 248: nome do grupo de WhatsApp do cliente (pesquisa)
  // Etapa 356: CPA médio dos últimos 90 dias (calculado no dia 1 de cada mês). null = ainda não calculado / sem resultado.
  cpa90d: number | null; // arredondado pra cima (real inteiro)
  cpa90dExact: number | null;
  cpa90dPeriod: string | null; // "AAAA-MM-DD..AAAA-MM-DD"
  tabOptimized: boolean; // marcação diária feita pelo gestor
  tabOptimizedDate: string | null;
}

export interface Binding {
  ad_account_id: string;
  client_name?: string | null;
  responsible?: string | null;
  cpa_target?: number | null;
  monthly_investment?: number | null;
  priority?: string | null;
  active?: boolean;
  archived?: boolean;
  client_since?: string | null;
  whatsapp_contact?: string | null;
  whatsapp_contact_2?: string | null;
  como_chamar?: string | null;
  nota_relacionamento?: string | null;
  wa_group_name?: string | null;
  cpa_90d?: number | string | null;
  cpa_90d_exact?: number | string | null;
  cpa_90d_period?: string | null;
  tab_optimized?: boolean | null;
  tab_optimized_date?: string | null;
}

export const normId = (id: string) => id.replace(/^act_/, "");

export function clienteFrom(b: Binding, selected: Set<string>): Cliente {
  const id = normId(b.ad_account_id);
  return {
    id,
    rawId: b.ad_account_id,
    name: (b.client_name ?? "").trim() || id,
    responsible: b.responsible?.trim() || null,
    cpaTarget: b.cpa_target != null ? Number(b.cpa_target) : null,
    monthly: b.monthly_investment != null ? Number(b.monthly_investment) : null,
    priority: b.priority ?? null,
    active: b.active !== false,
    archived: !!b.archived,
    selected: selected.has(id),
    clientSince: b.client_since ?? null,
    whatsapp: b.whatsapp_contact ?? null,
    whatsapp2: b.whatsapp_contact_2?.trim() || null,
    comoChamar: b.como_chamar?.trim() || null,
    notaRelacionamento: b.nota_relacionamento?.trim() || null,
    waGroup: b.wa_group_name?.trim() || null,
    cpa90d: b.cpa_90d != null ? Number(b.cpa_90d) : null,
    cpa90dExact: b.cpa_90d_exact != null ? Number(b.cpa_90d_exact) : null,
    cpa90dPeriod: b.cpa_90d_period ?? null,
    tabOptimized: !!b.tab_optimized,
    tabOptimizedDate: b.tab_optimized_date ?? null,
  };
}

export async function loadClientes(): Promise<Cliente[]> {
  const [a, b] = await Promise.all([
    fetch("/api/selected-accounts", { cache: "no-store" }).then((r) => r.json()),
    fetch("/api/account-bindings", { cache: "no-store" }).then((r) => r.json()),
  ]);
  if (b.error) throw new Error(b.error);
  const selected = new Set<string>(((a.accountIds ?? []) as string[]).map(normId));
  return ((b.bindings ?? []) as Binding[])
    .map((x) => clienteFrom(x, selected))
    .sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
}

export interface OfferFlags {
  exame: boolean;
  promo?: boolean; // Etapa 260: as 3 ofertas são GERAL (todas), EXAME e PROMO
  boleto?: boolean; // antigo (não é mais usado)
}

export interface Linha extends Cliente {
  nums: AccountNumbers | null; // null = a Meta não respondeu pra essa conta
  offers: OffersSummary | null;
  offersAt: string | null;
  // Etapa 242: investimento diário atual (orçamento do dia de tudo que está ligado). undefined = carregando; null = falhou.
  dailyBudget?: number | null;
  // Etapa 242: se a conta anuncia EXAME / BOLETO (GERAL todas anunciam). null = ainda não definido.
  flags: OfferFlags | null;
  // Etapa 303: os últimos 3 dias fechados + hoje, dia a dia (aba Gráficos do Acompanhamento). Sem a chave = cache antigo.
  ult4?: DailyCpaPoint[];
  // Etapa 306: os pontos diários que já vêm na busca (até ~62 dias) — período personalizado do Acompanhamento.
  daily?: DailyCpaPoint[];
}

// Etapa 303: 4 dias (3 fechados + hoje) a partir dos pontos diários que a carteira já busca; dia sem dado = zero.
export function ultimos4(points: DailyCpaPoint[] | undefined, cal = calendarSP()): DailyCpaPoint[] {
  const by = new Map((points ?? []).map((p) => [p.date, p]));
  const [y, m, d] = cal.today.split("-").map(Number);
  return [3, 2, 1, 0].map((k) => {
    const date = new Date(Date.UTC(y, m - 1, d - k)).toISOString().slice(0, 10);
    const p = by.get(date);
    return p ? { ...p } : { date, spend: 0, results: 0, cpa: null };
  });
}

export async function loadOfferFlags(): Promise<Record<string, OfferFlags>> {
  const d = await fetch("/api/estrategia/prefs?key=offer_flags", { cache: "no-store" }).then((r) => r.json());
  return d.value && typeof d.value === "object" ? (d.value as Record<string, OfferFlags>) : {};
}

export async function saveOfferFlags(all: Record<string, OfferFlags>): Promise<void> {
  const d = await fetch("/api/estrategia/prefs", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "offer_flags", value: all }),
  }).then((r) => r.json());
  if (d.error) throw new Error(d.error);
}

// Investimento diário atual: mesma conta do hub antigo (orçamento diário de campanhas/conjuntos ligados), em lotes.
// Etapa 350: via /api/estrategia/orcamento (guardado compartilhado — só vai à Meta a conta com orçamento velho).
async function budgetsFor(ids: string[], force = false): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const c = chunks[next++];
      try {
        const d = await fetch("/api/estrategia/orcamento", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(120_000),
          body: JSON.stringify({ accountIds: c, force }),
        }).then((r) => r.json());
        const b = (d.budgets ?? {}) as Record<string, number>;
        for (const id of c) {
          const x = b[normId(id)];
          out[normId(id)] = typeof x === "number" ? x : null;
        }
      } catch {
        for (const id of c) out[normId(id)] = null;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
}

// Contas por chamada ao daily-cpa (pra não estourar o tempo da função com 50 contas de uma vez).
const CHUNK = 10;

// Etapa 309: dias fechados do backup + hoje da Meta (1 pedido por conta). `failed` = contas em que a Meta não respondeu hoje.
async function dailyFor(
  ids: string[],
  days: number,
  force = false,
): Promise<{ out: Record<string, DailyCpaPoint[]>; failed: Set<string>; oldestAt: number | null }> {
  const out: Record<string, DailyCpaPoint[]> = {};
  const failed = new Set<string>();
  let oldestAt: number | null = null;
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const c = chunks[next++];
      try {
        const d = await fetch("/api/estrategia/hoje", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(120_000),
          body: JSON.stringify({ accountIds: c, days, force }),
        }).then((r) => r.json());
        if (d.error) throw new Error(d.error);
        if (typeof d.oldestAt === "number") oldestAt = oldestAt == null ? d.oldestAt : Math.min(oldestAt, d.oldestAt);
        for (const [k, v] of Object.entries((d.daily ?? {}) as Record<string, DailyCpaPoint[]>)) out[normId(k)] = v;
        for (const k of (d.failed ?? []) as string[]) failed.add(normId(k));
      } catch (e) {
        for (const k of c) failed.add(normId(k));
        // Um lote que falhou não derruba a tela: essas contas aparecem "sem dados" e o resto segue.
        console.error("estrategia daily err", (e as Error).message);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return { out, failed, oldestAt };
}

// Etapa 247: números travados — a carteira carregada fica guardada neste navegador e é o que aparece ao abrir, trocar de
// aba ou dar refresh. Busca de novo na Meta só no botão "Atualizar" ou quando os números ficaram velhos (Etapa 248:
// mais de 2 horas sem atualizar, ou de outro dia) — aí atualiza sozinho ao abrir ou ao voltar pra aba.
export const CACHE_KEY = "estr_carteira_v1";
export const STALE_MS = 2 * 3600_000;
export const isStale = (at: number | null) =>
  at == null || Date.now() - at > STALE_MS || new Date(at).toDateString() !== new Date().toDateString();
export function readCache<T>(key: string): { at: number; data: T } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const p = JSON.parse(raw) as { at?: number; data?: T };
    return typeof p.at === "number" && p.data != null ? { at: p.at, data: p.data } : null;
  } catch {
    return null;
  }
}
export function writeCache(key: string, data: unknown, at = Date.now()) {
  try {
    localStorage.setItem(key, JSON.stringify({ at, data }));
  } catch {
    /* sem espaço/sem armazenamento: segue só na memória */
  }
}

export function useCarteira() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const run = useRef(0);
  const atRef = useRef<number | null>(null);
  const linhasRef = useRef<Linha[] | null>(null);
  useEffect(() => {
    linhasRef.current = linhas;
  }, [linhas]);

  // Etapa 350: force = botão Atualizar (aceita número guardado de até 3 min); sem force = automático (até 15 min).
  const load = useCallback(async (force?: boolean) => {
    const f = force === true;
    const my = ++run.current;
    setLoading(true);
    setError(null);
    try {
      const clientes = (await loadClientes()).filter((c) => c.selected && c.active && !c.archived);
      const cal = calendarSP();
      // Etapa 294: busca o mês atual + o mês passado inteiro (até 62 dias), pra comparar cada período com a mesma fatia
      // anterior (este mês × mesmos dias do mês passado; últimos 7 × 7 antes; semana passada × retrasada).
      const days = Math.min(62, Math.max(41, cal.day + 31)); // 40 dias fechados no mínimo (backup) + hoje
      const [{ out: daily, failed, oldestAt }, offers, flagsSaved] = await Promise.all([
        dailyFor(
          clientes.map((c) => c.rawId),
          days,
          f,
        ),
        fetch("/api/analysis/offers", { cache: "no-store" })
          .then((r) => r.json())
          .catch(() => ({})),
        loadOfferFlags().catch(() => ({}) as Record<string, OfferFlags>),
      ]);
      if (my !== run.current) return;
      const snap = ((offers as { accounts?: Record<string, { at: string; summary: OffersSummary }> }).accounts ?? {}) as Record<
        string,
        { at: string; summary: OffersSummary }
      >;
      // Etapa 242: quem anuncia EXAME/BOLETO — na primeira vez, preenche sozinho pelo que rodou no mês (retrato das ofertas)
      // e grava. Depois disso só muda pela ficha do cliente.
      const flags: Record<string, OfferFlags> = { ...flagsSaved };
      let changed = false;
      for (const c of clientes) {
        if (flags[c.id] || !snap[c.id]) continue;
        const s = snap[c.id].summary;
        flags[c.id] = { exame: s.exame.status !== "INEXISTENTE", promo: s.promo.length > 0 };
        changed = true;
      }
      if (changed) void saveOfferFlags(flags).catch(() => {});
      // Etapa 309: conta em que a Meta não respondeu hoje fica com os números de antes (não zera). O orçamento diário
      // anterior fica na tela até o novo chegar (logo abaixo).
      const antes = new Map((linhasRef.current ?? []).map((l) => [l.id, l]));
      const novas: Linha[] = clientes.map((c) => {
        const old = antes.get(c.id);
        const ok = !!daily[c.id] && !failed.has(c.id);
        return {
          ...c,
          nums: ok ? numbersFrom(daily[c.id], cal) : (old?.nums ?? null),
          ult4: ok ? ultimos4(daily[c.id], cal) : old?.ult4,
          daily: ok ? daily[c.id] : old?.daily,
          offers: snap[c.id]?.summary ?? null,
          offersAt: snap[c.id]?.at ?? null,
          flags: flags[c.id] ?? null,
          dailyBudget: old?.dailyBudget,
        };
      });
      setLinhas(novas);
      // Etapa 350: "atualizado às" = o número mais antigo que veio (pode ter vindo do guardado de outra pessoa)
      const now = oldestAt != null ? Math.min(Date.now(), oldestAt) : Date.now();
      setAt(now);
      atRef.current = now;
      // Investimento diário atual: busca de novo em TODO Atualizar (pedido do Anderson); chega depois, sem segurar a tabela.
      void budgetsFor(clientes.map((c) => c.rawId), f).then((b) => {
        if (my !== run.current) return;
        setLinhas((cur) => {
          const next = (cur ?? []).map((l) => ({ ...l, dailyBudget: l.id in b ? b[l.id] : (l.dailyBudget ?? null) }));
          writeCache(CACHE_KEY, next, now);
          return next;
        });
      });
    } catch (e) {
      if (my === run.current) setError((e as Error).message);
    } finally {
      if (my === run.current) setLoading(false);
    }
  }, []);

  // Etapa 290/296: recarrega só o que vem da ficha (Supabase, nada da Meta) e junta com os números já carregados.
  const refreshFicha = useCallback(async () => {
    try {
      const all = await loadClientes();
      const vivos = all.filter((x) => x.selected && x.active && !x.archived);
      setLinhas((cur) => {
        if (!cur) return cur;
        const old = new Map(cur.map((l) => [l.id, l]));
        return vivos.map((x) => {
          const o = old.get(x.id);
          return o ? { ...o, ...x } : ({ ...x, nums: null, offers: null, offersAt: null, flags: null } as Linha);
        });
      });
    } catch {
      /* fica com o que já tem */
    }
  }, []);

  // Guarda também a tabela assim que chega (antes do investimento diário).
  useEffect(() => {
    if (linhas && atRef.current) writeCache(CACHE_KEY, linhas, atRef.current);
  }, [linhas]);

  useEffect(() => {
    const c = readCache<Linha[]>(CACHE_KEY);
    if (c) {
      // Números travados: mostra o que foi carregado da última vez.
      atRef.current = c.at;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lê os números guardados neste navegador
      setLinhas(c.data.map((l) => ({ ...l, waGroup: l.waGroup ?? null })));
      setAt(c.at);
    }
    // Etapa 257: só busca sozinho na primeira vez neste navegador. Depois disso, a Meta só é consultada no botão
    // "Atualizar" (as auditorias automáticas é que gastam as requisições; a tela não fica atualizando sozinha).
    if (!c) {
      void load();
      return;
    }
    // Etapa 290: o que vem da ficha do cliente (nome, gestor, prioridade, metas, grupo) é recarregado sempre que a tela
    // abre — é só o Supabase, nada da Meta. Conta que saiu da carteira some; conta nova entra (sem números até Atualizar).
    void refreshFicha();
  }, [load, refreshFicha]);

  const patchLinha = useCallback((id: string, patch: Partial<Linha>) => {
    setLinhas((cur) => (cur ?? []).map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);

  return { linhas, loading, error, at, reload: load, patchLinha, refreshFicha };
}

export function matchesResp(resp: string, responsible: string | null): boolean {
  if (!resp) return true;
  if (resp === "__none") return !responsible;
  return responsible === resp;
}
