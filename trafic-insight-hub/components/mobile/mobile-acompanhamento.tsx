"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePriorityOptions } from "@/lib/priority-context";
import { calendarSP, cpaOf, cpaSortKey, cpaTone, investimentoBaixo, ritmoOf, type CpaPeriod } from "@/lib/estrategia/calc";
import type { ActivityItem } from "@/lib/estrategia/activities";
import type { AlertasServer } from "@/components/estrategia/alertas";
import { matchesResp, readCache, useCarteira, writeCache } from "@/components/estrategia/use-carteira";
import { fmtBRL, fmtCpa, hhmm } from "@/components/estrategia/ui";
import { PushSetup } from "@/components/mobile/push-setup";

// Dez/2026: app no celular = Acompanhamento do Hub estratégico em cards (substitui as telas rápidas antigas de out/2026).
// Mesmos números e regras do quadro do computador (useCarteira, calc.ts): CPA verde no ideal, laranja até R$ 2 acima,
// vermelho mais de R$ 2 acima; Ritmo atrasado/adiantado (faixa de R$ 10); orçamento vermelho abaixo de 60% do ritmo médio.

const PERIODOS: Array<{ id: CpaPeriod; label: string }> = [
  { id: "h", label: "Hoje" },
  { id: "o", label: "Ontem" },
  { id: "u3", label: "3 dias" },
  { id: "u7", label: "7 dias" },
  { id: "m", label: "Mês" },
];
type Situ = "" | "ok" | "warn" | "bad";
type Ordem = "cpa" | "atrasado" | "prioridade" | "otim";
const PREFS_KEY = "m_acomp_prefs";
const PRIO_NIVEL: Record<string, number> = { critica: 4, alta: 3, media: 2, baixa: 1, inauguracao: 4 };
const PRIO_RANK: Record<string, number> = { inauguracao: 0, critica: 1, alta: 2, media: 3, baixa: 4 };
const COR: Record<"ok" | "warn" | "bad" | "off", string> = { ok: "#34D399", warn: "#FB923C", bad: "#F87171", off: "#E4E7EE" };

function ultimaOtim(acts: ActivityItem[] | undefined): number | null {
  const x = acts?.find((a) => a.relevant);
  return x ? Date.parse(x.time) : null;
}

export function MobileAcompanhamento() {
  const { linhas, loading, error, at, reload } = useCarteira();
  const { options } = usePriorityOptions();
  const [periodo, setPeriodo] = useState<CpaPeriod>("h");
  const [situ, setSitu] = useState<Situ>("");
  const [resp, setResp] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("cpa");
  const [soSens, setSoSens] = useState(false);
  const [sens, setSens] = useState<Record<string, boolean>>({});
  const [srv, setSrv] = useState<AlertasServer | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // filtros lembrados neste celular
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as { periodo?: CpaPeriod; resp?: string; ordem?: Ordem; soSens?: boolean } | null;
      /* eslint-disable react-hooks/set-state-in-effect -- filtros guardados neste navegador */
      if (v?.periodo) setPeriodo(v.periodo);
      if (v?.resp != null) setResp(v.resp);
      if (v?.ordem) setOrdem(v.ordem);
      if (v?.soSens) setSoSens(true);
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch {
      /* sem armazenamento */
    }
    fetch("/api/estrategia/prefs?key=contas_sensiveis", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setSens(d?.value && typeof d.value === "object" ? (d.value as Record<string, boolean>) : {}))
      .catch(() => {});
  }, []);
  const guardar = (patch: Partial<{ periodo: CpaPeriod; resp: string; ordem: Ordem; soSens: boolean }>) => {
    try {
      const cur = { periodo, resp, ordem, soSens, ...patch };
      localStorage.setItem(PREFS_KEY, JSON.stringify(cur));
    } catch {
      /* só nesta sessão */
    }
  };

  // Saldo/pagamento e otimizações: o mesmo retrato que o computador guarda (estr_alertas_v1).
  const ids = useMemo(() => (linhas ?? []).map((l) => l.id).join(","), [linhas]);
  const loadOtim = useCallback(async (accountIds: string[], force = false) => {
    if (!accountIds.length) return;
    try {
      const d = await fetch("/api/estrategia/otimizacoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountIds, force }),
      }).then((r) => r.json());
      if (d.error) return;
      setSrv((cur0) => {
        const cur: AlertasServer = cur0 ?? { balance: [], payment: [], errors: [], location: [], activities: {}, activitiesFailed: [], warnings: [], at: new Date().toISOString() };
        const next = { ...cur, activities: { ...cur.activities, ...(d.activities ?? {}) }, activitiesFailed: d.failed ?? [] };
        writeCache("estr_alertas_v1", next);
        return next;
      });
    } catch {
      /* fica com o que já tinha */
    }
  }, []);
  useEffect(() => {
    if (!ids) return;
    const c = readCache<AlertasServer>("estr_alertas_v1");
    if (c && new Date(c.at).toDateString() === new Date().toDateString()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- retrato guardado neste navegador
      setSrv(c.data);
      if (Object.keys(c.data.activities ?? {}).length) return;
    }
    void (async () => {
      try {
        const d = await fetch("/api/estrategia/alertas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountIds: ids.split(",") }),
        }).then((r) => r.json());
        if (!d.error) {
          setSrv(d as AlertasServer);
          writeCache("estr_alertas_v1", d);
        }
      } catch {
        /* sem a faixa de pagamento até a próxima */
      }
      void loadOtim(ids.split(","));
    })();
  }, [ids, loadOtim]);

  function atualizar() {
    setNow(Date.now());
    void reload(true);
    if (ids) void loadOtim(ids.split(","), true);
  }

  const pagamento = useMemo(() => {
    const m: Record<string, string> = {};
    for (const b of srv?.balance ?? []) if (b.low && !b.handled) m[b.ad_account_id.replace(/^act_/, "")] = `Saldo baixo: ${fmtBRL(b.balance)}`;
    for (const p of srv?.payment ?? []) if (p.reason) m[p.ad_account_id.replace(/^act_/, "")] = `Pagamento: ${p.reason}`;
    return m;
  }, [srv]);
  const isSens = useCallback((id: string) => !!sens[id] || !!sens[`act_${id}`], [sens]);
  const responsaveis = useMemo(
    () => [...new Set((linhas ?? []).map((l) => l.responsible).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [linhas],
  );

  const cal = useMemo(() => (at ? calendarSP(new Date(at)) : calendarSP()), [at]);
  const base = useMemo(
    () =>
      (linhas ?? [])
        .filter((l) => matchesResp(resp, l.responsible))
        .filter((l) => !soSens || isSens(l.id))
        .map((l) => {
          const sum = l.nums?.periods?.[periodo] ?? null;
          const cpa = sum ? cpaOf(sum) : null;
          const tone = cpa === Infinity ? "bad" : cpaTone(cpa, l.cpaTarget);
          return { l, sum, cpa, tone, r: ritmoOf(l.monthly, l.nums?.untilYesterday ?? 0, cal) };
        }),
    [linhas, resp, soSens, isSens, periodo, cal],
  );
  const cont = useMemo(() => {
    const c = { ok: 0, warn: 0, bad: 0 };
    for (const x of base) if (x.tone === "ok" || x.tone === "warn" || x.tone === "bad") c[x.tone] += 1;
    return c;
  }, [base]);
  const rows = useMemo(() => {
    const list = situ ? base.filter((x) => x.tone === situ) : [...base];
    list.sort((a, b) => {
      if (ordem === "atrasado") return (b.r.gap ?? -Infinity) - (a.r.gap ?? -Infinity);
      if (ordem === "prioridade") return (PRIO_RANK[a.l.priority ?? ""] ?? 5) - (PRIO_RANK[b.l.priority ?? ""] ?? 5);
      if (ordem === "otim") return (ultimaOtim(srv?.activities?.[a.l.id]) ?? 0) - (ultimaOtim(srv?.activities?.[b.l.id]) ?? 0);
      return cpaSortKey(b.cpa, b.l.cpaTarget) - cpaSortKey(a.cpa, a.l.cpaTarget);
    });
    return list;
  }, [base, situ, ordem, srv]);

  const chip = (on: boolean) =>
    `h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-semibold whitespace-nowrap ${
      on ? "border-[#60A5FA] bg-[#60A5FA]/15 text-[#BFDBFE]" : "border-white/10 bg-[#14223F] text-[#CBD5E1]"
    }`;
  const select = "h-10 w-full rounded-[10px] border border-white/10 bg-[#14223F] px-2.5 text-sm text-[#E4E7EE] [color-scheme:dark]";

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#070F1F] text-[#E4E7EE]">
      <header
        className="sticky top-0 z-30 flex items-center gap-2.5 border-b border-white/[0.08] bg-[#0B1730]/95 px-4 pb-3 backdrop-blur-xl"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 0.75rem)" }}
      >
        <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-[#60A5FA] text-[#071225]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 17l6-6 4 4 8-8" />
            <path d="M14 7h7v7" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-lg leading-tight font-extrabold tracking-tight">Acompanhamento</h1>
          <p className="truncate text-xs text-[#94A3B8]">
            {loading ? "Atualizando…" : at ? `Atualizado às ${hhmm(at)}` : "Sem números ainda"} · {(linhas ?? []).length} contas
          </p>
        </div>
        <Link href="/estrategia/trafego" className="flex h-11 shrink-0 items-center rounded-xl px-2 text-xs font-semibold text-[#93C5FD]">
          Hub completo
        </Link>
        <button
          onClick={atualizar}
          disabled={loading}
          aria-label="Atualizar números"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#14223F] disabled:opacity-60"
        >
          <svg className={loading ? "animate-spin" : ""} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
        </button>
      </header>

      <div className="flex flex-col gap-3 px-4 pt-3.5">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["ok", "No ideal"],
              ["warn", "Atenção"],
              ["bad", "Crítico"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setSitu(situ === k ? "" : k)}
              aria-pressed={situ === k}
              className="flex min-h-[58px] flex-col items-start rounded-xl border bg-[#0B1730] px-3 py-2.5 text-left"
              style={{ borderColor: situ === k ? COR[k] : "rgba(255,255,255,0.08)" }}
            >
              <span className="text-[22px] leading-none font-bold" style={{ color: COR[k] }}>
                {cont[k]}
              </span>
              <span className="mt-1 text-xs text-[#94A3B8]">{label}</span>
            </button>
          ))}
        </div>

        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5">
          {PERIODOS.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setPeriodo(p.id);
                guardar({ periodo: p.id });
              }}
              aria-pressed={periodo === p.id}
              className={chip(periodo === p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] text-[#94A3B8]">
            Responsável
            <select
              value={resp}
              onChange={(e) => {
                setResp(e.target.value);
                guardar({ resp: e.target.value });
              }}
              className={select}
            >
              <option value="">Todos</option>
              {responsaveis.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="__none">Sem responsável</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] text-[#94A3B8]">
            Ordenar
            <select
              value={ordem}
              onChange={(e) => {
                setOrdem(e.target.value as Ordem);
                guardar({ ordem: e.target.value as Ordem });
              }}
              className={select}
            >
              <option value="cpa">Pior CPA</option>
              <option value="atrasado">Mais atrasado</option>
              <option value="prioridade">Prioridade</option>
              <option value="otim">Sem otimização</option>
            </select>
          </label>
          <button
            onClick={() => {
              setSoSens(!soSens);
              guardar({ soSens: !soSens });
            }}
            aria-pressed={soSens}
            className={`${chip(soSens)} h-10`}
          >
            Só sensíveis
          </button>
        </div>
      </div>

      <main className="flex flex-col gap-2.5 px-4 pt-3.5" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 2rem)" }}>
        {error ? <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p> : null}
        {!linhas ? <p className="py-10 text-center text-sm text-[#94A3B8]">Carregando contas…</p> : null}
        {linhas && rows.length === 0 ? <p className="py-10 text-center text-sm text-[#94A3B8]">Nenhuma conta nesse filtro.</p> : null}
        {rows.map(({ l, sum, cpa, tone, r }) => {
          const prio = options.find((o) => o.id === l.priority);
          const nivel = l.priority ? (PRIO_NIVEL[l.priority] ?? 1) : 0;
          const pag = pagamento[l.id];
          const { baixo } = investimentoBaixo(l.dailyBudget, r);
          const gap = r.gap;
          const atraso = gap == null ? null : Math.abs(gap) < 10 ? "em dia" : gap > 0 ? `atrasado ${fmtBRL(gap)}` : `adiantado ${fmtBRL(-gap)}`;
          const acts = srv?.activities?.[l.id];
          const failed = srv?.activitiesFailed?.includes(l.id);
          const t = ultimaOtim(acts);
          const dias = t != null ? Math.floor((now - t) / 86_400_000) : null;
          const otim = !srv || (!acts && !failed) ? "…" : failed ? "—" : dias == null ? "+7 d" : dias === 0 ? "hoje" : `há ${dias} d`;
          const otimRuim = dias == null ? !!acts : dias >= 3;
          const pct = l.monthly && l.nums ? Math.round((l.nums.monthSpend / l.monthly) * 100) : null;
          return (
            <article
              key={l.id}
              className="flex flex-col gap-3 rounded-2xl border bg-[#14223F] p-3.5"
              style={{ borderColor: pag ? "rgba(248,113,113,0.55)" : "rgba(255,255,255,0.08)" }}
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-bold">{l.name}</h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#94A3B8]">
                    <span>{l.responsible ?? "sem responsável"}</span>
                    {prio ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-end gap-[2px]" aria-hidden="true">
                          {[1, 2, 3, 4].map((n) => (
                            <span key={n} className="w-[3px] rounded-[1px]" style={{ height: 3 + n * 2, backgroundColor: nivel >= n ? prio.color : "rgba(255,255,255,0.15)" }} />
                          ))}
                        </span>
                        <span className="font-semibold" style={{ color: prio.color }}>
                          {prio.label}
                        </span>
                      </>
                    ) : null}
                    {isSens(l.id) ? <span className="font-semibold text-[#C4B5FD]">· Sensível</span> : null}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[22px] leading-tight font-bold" style={{ color: COR[tone === "info" ? "off" : tone] }}>
                    {l.nums ? fmtCpa(cpa) : "—"}
                  </div>
                  {l.cpaTarget != null ? <div className="text-xs text-[#94A3B8]">ideal {fmtBRL(l.cpaTarget)}</div> : null}
                </div>
              </div>
              {pag ? <div className="rounded-lg bg-[#B91C1C] px-2.5 py-1.5 text-xs font-semibold text-white">{pag}</div> : null}
              <div className="grid grid-cols-3 gap-2">
                <div className="min-w-0 rounded-[10px] bg-[#0B1730] px-2.5 py-2">
                  <div className="text-[11px] text-[#94A3B8]">Ritmo</div>
                  <div className={`truncate text-[13px] font-semibold ${baixo ? "text-[#F87171]" : ""}`}>
                    {l.dailyBudget === undefined ? "…" : l.dailyBudget == null ? "—" : `${fmtBRL(l.dailyBudget)}/dia`}
                  </div>
                  {atraso ? <div className={`truncate text-[11px] ${gap != null && gap >= 10 ? "text-[#FDBA74]" : "text-[#94A3B8]"}`}>{atraso}</div> : null}
                </div>
                <div className="min-w-0 rounded-[10px] bg-[#0B1730] px-2.5 py-2">
                  <div className="text-[11px] text-[#94A3B8]">Investido</div>
                  <div className="truncate text-[13px] font-semibold">{sum ? fmtBRL(sum.spend) : "—"}</div>
                  {pct != null ? <div className={`truncate text-[11px] ${pct > 100 ? "text-[#FDBA74]" : "text-[#94A3B8]"}`}>{pct}% da verba</div> : null}
                </div>
                <div className="min-w-0 rounded-[10px] bg-[#0B1730] px-2.5 py-2">
                  <div className="text-[11px] text-[#94A3B8]">Leads</div>
                  <div className="truncate text-[13px] font-semibold">{sum ? new Intl.NumberFormat("pt-BR").format(Math.round(sum.results)) : "—"}</div>
                  <div className={`truncate text-[11px] ${otimRuim ? "text-[#F87171]" : "text-[#94A3B8]"}`}>otim. {otim}</div>
                </div>
              </div>
            </article>
          );
        })}
        <div className="mt-2">
          <PushSetup />
        </div>
      </main>
    </div>
  );
}
