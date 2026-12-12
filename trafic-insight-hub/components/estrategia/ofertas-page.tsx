"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Btn, Card, Pill, fmtBRL, fmtInt } from "@/components/estrategia/ui";
import { cpaTone, type Tone } from "@/lib/estrategia/calc";
import { loadClientes, loadOfferFlags, matchesResp, type Cliente, type OfferFlags } from "@/components/estrategia/use-carteira";
import { OfertasNomenclatura, type PendingAdset } from "@/components/estrategia/ofertas-nomenclatura";
import { OfertasConfig, ofertasDaConta, type CfgKind, type OffersSnap } from "@/components/estrategia/ofertas-config";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Dez/2026: aba Ofertas redesenhada (técnicas de UX/UI) e dividida em 3 telas:
//   • Visão das ofertas — uma linha por conta, Geral/Promo/Exame/Inauguração lado a lado, CPA colorido pelo ideal da
//     ficha e a % do investimento de hoje de cada oferta (visível, sem precisar passar o mouse);
//   • Nomenclatura — exclusiva pra ajustar os nomes dos conjuntos fora da regra (components/estrategia/ofertas-nomenclatura);
//   • Ofertas de cada conta — o que cada conta anuncia + o que está faltando (components/estrategia/ofertas-config).
// Abre com a ÚLTIMA LEITURA GUARDADA no banco (instantâneo); a Meta só é lida no botão "Atualizar leitura" ou no ↻.

type OfferKind = "geral" | "promo" | "exame" | "inauguracao";
type OfferMetric = { spend: number; conversations: number; cpa: number | null; todaySpend: number; investmentPercentage: number | null };
type OfferAccount = {
  id: string;
  name: string;
  spend: number | null;
  conversations: number | null;
  cpa: number | null;
  todaySpend: number | null;
  offers: Partial<Record<OfferKind, OfferMetric>> | null;
  pending: PendingAdset[];
  metricsError: string | null;
  hasActiveExam: boolean;
  examExpected: boolean;
};
type ScanResult = {
  range: { cpa: { since: string; until: string }; investment: { since: string; until: string } };
  scannedAt: string;
  accounts: OfferAccount[];
  failed: Array<{ id: string; name: string; error: string }>;
};

type Aba = "visao" | "nomenclatura" | "config";
type Filtro = "todas" | "acima";
type Ordem = "pior" | "hoje" | "nome";

const OFFERS: Array<{ id: OfferKind; label: string; bar: string; dot: string }> = [
  { id: "geral", label: "Geral", bar: "bg-blue-500", dot: "bg-blue-500" },
  { id: "promo", label: "Promo", bar: "bg-violet-500", dot: "bg-violet-500" },
  { id: "exame", label: "Exame", bar: "bg-teal-500", dot: "bg-teal-500" },
  { id: "inauguracao", label: "Inauguração", bar: "bg-orange-500", dot: "bg-orange-500" },
];

const TONE_TEXT: Record<Tone, string> = {
  ok: "dentro do ideal",
  warn: "até R$ 2 acima do ideal",
  bad: "mais de R$ 2 acima do ideal",
  info: "",
  off: "sem CPA ideal na ficha",
};

function dateLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

const pct = (value: number | null | undefined) =>
  value == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 }).format(value);

// Pior oferta da conta em relação ao ideal (R$ acima). Sem ideal = não entra na conta de "acima".
function worstExcess(account: OfferAccount, target: number | null): number | null {
  if (target == null || !account.offers) return null;
  let worst: number | null = null;
  for (const { id } of OFFERS) {
    const m = account.offers[id];
    if (!m || m.spend <= 0) continue;
    const excess = m.cpa == null ? m.spend : m.cpa - target; // gastou sem conversa = pior caso
    worst = worst == null ? excess : Math.max(worst, excess);
  }
  return worst;
}
const isAcima = (a: OfferAccount, target: number | null) => (worstExcess(a, target) ?? 0) > 0;

function IconSearch() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function Stat({ label, value, hint, tone, active, onClick }: { label: string; value: number | string; hint: string; tone: "neutral" | "bad" | "warn" | "info"; active?: boolean; onClick: () => void }) {
  const accent = { neutral: "text-zinc-900 dark:text-white", bad: "text-red-600 dark:text-red-300", warn: "text-amber-600 dark:text-amber-300", info: "text-blue-700 dark:text-blue-300" }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border bg-white p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:bg-[#0D1830] ${
        active ? "border-blue-600 ring-2 ring-blue-600/20 dark:border-blue-400" : "border-zinc-200 dark:border-white/10"
      }`}
    >
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className={`mt-1 font-display text-2xl font-extrabold tabular-nums ${accent}`}>{value}</div>
      <div className="mt-0.5 text-[11px] text-zinc-500">{hint}</div>
    </button>
  );
}

// Barra + as % por escrito (o que importa é a divisão, não o valor em R$).
function DistBar({ account }: { account: OfferAccount }) {
  const total = account.todaySpend ?? 0;
  if (!account.offers || total <= 0) {
    return (
      <div>
        <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-white/5" />
        <div className="mt-1 text-xs text-zinc-400">Sem investimento no dia</div>
      </div>
    );
  }
  const parts = OFFERS.map((o) => ({ ...o, share: account.offers?.[o.id]?.investmentPercentage ?? 0 })).filter((p) => p.share > 0);
  return (
    <div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-white/5" aria-hidden>
        {parts.map((p) => <div key={p.id} className={p.bar} style={{ width: `${p.share * 100}%` }} />)}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-2 text-xs font-medium tabular-nums">
        {parts.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1"><span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} />{p.label} {pct(p.share)}</span>
        ))}
      </div>
    </div>
  );
}

function OfferCell({ metric, target, wants }: { metric: OfferMetric | undefined; target: number | null; wants: boolean | null }) {
  if (!metric || metric.spend <= 0) {
    if (wants === false) return <span className="text-xs text-zinc-400">Não anuncia</span>;
    if (wants === true) return <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Não rodou</span>;
    return <span className="text-xs text-zinc-400">Não rodou</span>;
  }
  const tone: Tone = metric.cpa == null ? (target != null ? "bad" : "off") : cpaTone(metric.cpa, target);
  return (
    <div>
      <Pill tone={tone} title={metric.cpa == null ? "Gastou e não teve conversa" : TONE_TEXT[tone]}>{metric.cpa == null ? "sem conversa" : fmtBRL(metric.cpa)}</Pill>
      <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
        <b className="font-semibold text-zinc-700 dark:text-zinc-300">{pct(metric.investmentPercentage ?? 0)}</b> do dia · {fmtInt(metric.conversations)} conv
      </div>
    </div>
  );
}

function SkeletonRows() {
  return (
    <Card className="divide-y divide-zinc-200 dark:divide-white/10" aria-busy="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="grid animate-pulse grid-cols-[1.6fr_1.2fr_repeat(4,0.9fr)_0.7fr] items-center gap-4 px-4 py-4">
          <div className="space-y-2"><div className="h-3.5 w-40 rounded bg-zinc-200 dark:bg-white/10" /><div className="h-2.5 w-24 rounded bg-zinc-100 dark:bg-white/5" /></div>
          <div className="h-2 rounded-full bg-zinc-200 dark:bg-white/10" />
          {[0, 1, 2, 3].map((k) => <div key={k} className="h-5 w-20 rounded bg-zinc-200 dark:bg-white/10" />)}
          <div className="h-5 w-16 rounded bg-zinc-200 dark:bg-white/10" />
        </div>
      ))}
    </Card>
  );
}

export function OfertasPage() {
  const { ui } = useEstr();
  const [aba, setAba] = useState<Aba>("visao");
  const [data, setData] = useState<ScanResult | null>(null);
  const [clientesList, setClientesList] = useState<Cliente[]>([]);
  const [flags, setFlags] = useState<Record<string, OfferFlags> | null>(null);
  const [offersSnap, setOffersSnap] = useState<OffersSnap>({});
  const [ivsIds, setIvsIds] = useState<Set<string> | null>(null);
  const [loading, setLoading] = useState(true); // começa carregando a leitura guardada
  const [rescanningId, setRescanningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [ordem, setOrdem] = useState<Ordem>("pior");
  const [q, setQ] = useState("");
  const [nomQuery, setNomQuery] = useState("");
  const [cfgSoFaltando, setCfgSoFaltando] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const buscaRef = useRef<HTMLInputElement>(null);

  const scan = useCallback(async (accountId?: string) => {
    if (accountId) setRescanningId(accountId);
    else setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/estrategia/ofertas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountId ? { accountId } : {}),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "Não foi possível ler as ofertas.");
      if (!accountId) {
        setData(result as ScanResult);
      } else {
        setData((current) => {
          if (!current) return result as ScanResult;
          const changedIds = new Set<string>([...(result.accounts as OfferAccount[]).map((i) => i.id), ...(result.failed as Array<{ id: string }>).map((i) => i.id)]);
          return {
            ...current,
            accounts: [...current.accounts.filter((i) => !changedIds.has(i.id)), ...(result.accounts as OfferAccount[])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
            failed: [...current.failed.filter((i) => !changedIds.has(i.id)), ...(result.failed as ScanResult["failed"])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
          };
        });
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
      setRescanningId(null);
    }
  }, []);

  // Abre com a última leitura guardada no banco (instantâneo). Só lê a Meta sozinho se nunca houve leitura.
  useEffect(() => {
    let alive = true;
    fetch("/api/estrategia/ofertas", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d.snapshot) {
          setData(d.snapshot as ScanResult);
          setLoading(false);
        } else void scan();
      })
      .catch(() => { if (alive) void scan(); });
    loadClientes().then((list) => { if (alive) setClientesList(list); }).catch(() => undefined);
    loadOfferFlags().then((f) => { if (alive) setFlags(f); }).catch(() => { if (alive) setFlags({}); });
    fetch("/api/analysis/offers", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        setOffersSnap(d.accounts ?? {});
        setIvsIds(new Set<string>(d.ivsIds ?? []));
      })
      .catch(() => { if (alive) setIvsIds(new Set()); });
    return () => { alive = false; };
  }, [scan]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "/" && aba === "visao" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        buscaRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aba]);

  const clientes = useMemo(() => new Map(clientesList.map((c) => [c.id, c])), [clientesList]);
  const targetOf = useCallback((id: string) => clientes.get(id)?.cpaTarget ?? null, [clientes]);

  // Filtro "Responsável" do cabeçalho vale nas 3 telas.
  const doResp = useMemo(() => (data?.accounts ?? []).filter((a) => matchesResp(ui.resp, clientes.get(a.id)?.responsible ?? null)), [data, clientes, ui.resp]);
  const carteiraResp = useMemo(
    () => clientesList.filter((c) => c.active && !c.archived && c.selected && matchesResp(ui.resp, c.responsible)),
    [clientesList, ui.resp],
  );

  const wantsOf = useCallback((id: string): Record<CfgKind, boolean> | null => {
    const c = clientes.get(id);
    if (!c || !flags) return null;
    return ofertasDaConta(c, flags[id], offersSnap[id]?.summary).wants;
  }, [clientes, flags, offersSnap]);

  const counts = useMemo(() => ({
    todas: doResp.length,
    acima: doResp.filter((a) => isAcima(a, targetOf(a.id))).length,
    pendencias: doResp.reduce((s, a) => s + a.pending.length, 0),
    faltando: flags ? carteiraResp.filter((c) => ofertasDaConta(c, flags[c.id], offersSnap[c.id]?.summary).missing.length > 0).length : null,
  }), [doResp, targetOf, carteiraResp, flags, offersSnap]);

  const visiveis = useMemo(() => {
    const termo = q.trim().toLocaleLowerCase("pt-BR");
    const list = doResp.filter((a) => {
      if (filtro === "acima" && !isAcima(a, targetOf(a.id))) return false;
      if (!termo) return true;
      const resp = clientes.get(a.id)?.responsible ?? "";
      return a.name.toLocaleLowerCase("pt-BR").includes(termo) || resp.toLocaleLowerCase("pt-BR").includes(termo);
    });
    const byName = (x: OfferAccount, y: OfferAccount) => x.name.localeCompare(y.name, "pt-BR");
    return [...list].sort((x, y) => {
      if (ordem === "nome") return byName(x, y);
      if (ordem === "hoje") return (y.todaySpend ?? 0) - (x.todaySpend ?? 0) || byName(x, y);
      const wx = worstExcess(x, targetOf(x.id));
      const wy = worstExcess(y, targetOf(y.id));
      if (wx == null && wy == null) return byName(x, y);
      if (wx == null) return 1;
      if (wy == null) return -1;
      return wy - wx || byName(x, y);
    });
  }, [doResp, filtro, ordem, q, clientes, targetOf]);

  const readDay = data?.scannedAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(data.scannedAt)) : null;
  const todayDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const readIsOld = !!readDay && readDay !== todayDay;
  const lastRead = data?.scannedAt
    ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...(readIsOld ? { day: "2-digit", month: "2-digit" } : {}), hour: "2-digit", minute: "2-digit" }).format(new Date(data.scannedAt))
    : null;
  const busy = loading || !!rescanningId;

  function goNomenclatura(query = "") {
    setNomQuery(query);
    setAba("nomenclatura");
  }

  function dropPending(done: Array<{ accountId: string; adsetId: string }>) {
    const keys = new Set(done.map((d) => `${d.accountId}:${d.adsetId}`));
    setData((cur) => cur ? { ...cur, accounts: cur.accounts.map((a) => ({ ...a, pending: a.pending.filter((p) => !keys.has(`${a.id}:${p.id}`)) })) } : cur);
  }

  const GRID = "grid grid-cols-[minmax(190px,1.5fr)_minmax(170px,1.2fr)_repeat(4,minmax(115px,0.85fr))_minmax(100px,0.7fr)] items-center gap-4";
  const TABS: Array<{ id: Aba; label: string; badge?: number | null }> = [
    { id: "visao", label: "Visão das ofertas" },
    { id: "nomenclatura", label: "Nomenclatura", badge: data ? counts.pendencias : null },
    { id: "config", label: "Ofertas de cada conta", badge: counts.faltando },
  ];

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Ofertas"
        sub={data ? `CPA de ${dateLabel(data.range.cpa.since)} a ${dateLabel(data.range.cpa.until)} (2 dias + o dia da leitura) · % do investimento do dia da leitura${lastRead ? ` · leitura salva ${readIsOld ? "em" : "às"} ${lastRead}` : ""}` : "Geral, Promo, Exame e Inauguração de cada conta, lado a lado"}
      >
        {aba !== "config" ? (
          <Btn primary onClick={() => void scan()} disabled={busy}>{loading ? "Lendo contas…" : "Atualizar leitura"}</Btn>
        ) : null}
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        {/* Abas internas */}
        <div role="tablist" aria-label="Telas de Ofertas" className="flex gap-1 border-b border-zinc-200 dark:border-white/10">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={aba === t.id}
              onClick={() => setAba(t.id)}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${
                aba === t.id ? "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300" : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              }`}
            >
              {t.label}
              {t.badge ? <span className="rounded-full bg-amber-500 px-1.5 text-[11px] leading-5 font-bold text-zinc-900 tabular-nums">{t.badge}</span> : null}
            </button>
          ))}
        </div>

        {error ? (
          <Card className="flex items-start justify-between gap-3 border-red-500/30 p-3 text-sm text-red-700 dark:text-red-300">
            <span>Não foi possível concluir: {error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Fechar aviso" className="text-xs opacity-70 hover:opacity-100">✕</button>
          </Card>
        ) : null}
        {notice ? (
          <Card className="flex items-start justify-between gap-3 border-emerald-500/30 p-3 text-sm text-emerald-700 dark:text-emerald-300">
            <span role="status">{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="text-xs opacity-70 hover:opacity-100">✕</button>
          </Card>
        ) : null}
        {readIsOld && !loading && aba !== "config" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/5 px-4 py-2.5 text-sm text-blue-800 dark:text-blue-200">
            <span>Você está vendo a leitura salva em {lastRead}. Os números de hoje ainda não foram lidos.</span>
            <Btn small primary onClick={() => void scan()} disabled={busy}>Ler agora</Btn>
          </div>
        ) : null}

        {aba === "nomenclatura" ? (
          !data && loading ? <SkeletonRows /> : data ? (
            <OfertasNomenclatura
              key={nomQuery} // trocar a conta pesquisada recomeça a tela já filtrada
              accounts={doResp}
              clientes={clientes}
              initialQuery={nomQuery}
              busy={busy}
              rescanningId={rescanningId}
              onRescan={(id) => scan(id)}
              onRenamed={dropPending}
              onNotice={setNotice}
              onError={setError}
            />
          ) : null
        ) : null}

        {aba === "config" ? (
          <OfertasConfig clientes={carteiraResp} flags={flags} setFlags={setFlags} snap={offersSnap} ivsIds={ivsIds} initialSoFaltando={cfgSoFaltando} onNotice={setNotice} />
        ) : null}

        {aba === "visao" ? (
          <>
            {/* Resumo: os 2 primeiros filtram a lista; os 2 últimos levam pra tela certa. */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Contas lidas" value={data ? counts.todas : "—"} hint="Ver todas" tone="neutral" active={filtro === "todas"} onClick={() => setFiltro("todas")} />
              <Stat label="Com oferta acima do ideal" value={data ? counts.acima : "—"} hint="Alguma oferta com CPA maior que o ideal" tone={counts.acima ? "bad" : "neutral"} active={filtro === "acima"} onClick={() => setFiltro(filtro === "acima" ? "todas" : "acima")} />
              <Stat label="Conjuntos fora da nomenclatura" value={data ? counts.pendencias : "—"} hint="Abrir a tela de Nomenclatura →" tone={counts.pendencias ? "warn" : "neutral"} onClick={() => goNomenclatura()} />
              <Stat label="Contas com oferta faltando" value={counts.faltando ?? "—"} hint="Abrir Ofertas de cada conta →" tone={counts.faltando ? "info" : "neutral"} onClick={() => { setCfgSoFaltando(true); setAba("config"); }} />
            </div>

            {data?.failed.length ? (
              <div className="rounded-xl border border-amber-500/30 text-sm">
                <button type="button" onClick={() => setShowFailed(!showFailed)} aria-expanded={showFailed} className="flex w-full items-center justify-between px-4 py-2.5 font-medium text-amber-800 dark:text-amber-200">
                  <span>{data.failed.length} conta(s) não foram lidas pela Meta</span>
                  <Chevron open={showFailed} />
                </button>
                {showFailed ? (
                  <div className="divide-y divide-amber-500/20 border-t border-amber-500/20">
                    {data.failed.map((item) => (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                        <div>
                          <div className="font-semibold">{item.name}</div>
                          <div className="text-xs text-amber-700 dark:text-amber-300">{item.error}</div>
                        </div>
                        <Btn small onClick={() => void scan(item.id)} disabled={busy}>{rescanningId === item.id ? "Lendo…" : "Tentar de novo"}</Btn>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 sm:w-72 dark:border-white/10 dark:bg-[#14223F]">
                <span className="text-zinc-400"><IconSearch /></span>
                <input ref={buscaRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar conta ou responsável…  ( / )" aria-label="Pesquisar conta ou responsável" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400" />
                {q ? <button type="button" onClick={() => setQ("")} aria-label="Limpar pesquisa" className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">✕</button> : null}
              </label>
              <select aria-label="Ordenar" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]">
                <option value="pior">Ordenar: pior oferta primeiro</option>
                <option value="hoje">Ordenar: maior investimento no dia</option>
                <option value="nome">Ordenar: nome</option>
              </select>
              <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                {OFFERS.map((o) => <span key={o.id} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${o.dot}`} />{o.label}</span>)}
                <button type="button" onClick={() => setShowHelp(!showHelp)} aria-expanded={showHelp} className="font-semibold text-blue-700 hover:underline dark:text-blue-300">
                  {showHelp ? "Fechar ajuda" : "Como ler esta tela"}
                </button>
              </div>
            </div>

            {showHelp ? (
              <Card className="grid gap-3 p-4 text-sm text-zinc-600 sm:grid-cols-3 dark:text-zinc-300">
                <div>
                  <div className="mb-1 font-semibold text-zinc-900 dark:text-white">CPA de cada oferta</div>
                  Últimos 2 dias + o dia da leitura, comparado ao CPA ideal da ficha:
                  <div className="mt-2 flex flex-wrap gap-1.5"><Pill tone="ok">dentro do ideal</Pill><Pill tone="warn">até R$ 2 acima</Pill><Pill tone="bad">mais de R$ 2 acima</Pill><Pill tone="off">sem ideal na ficha</Pill></div>
                </div>
                <div>
                  <div className="mb-1 font-semibold text-zinc-900 dark:text-white">% do investimento</div>
                  Quanto do investimento do dia foi pra cada oferta. Aparece na barra e embaixo de cada CPA (“49% do dia”).
                </div>
                <div>
                  <div className="mb-1 font-semibold text-zinc-900 dark:text-white">“Não rodou” em amarelo</div>
                  A oferta é obrigatória nessa conta (Ofertas de cada conta), mas não gastou nada no período.
                </div>
              </Card>
            ) : null}

            {!data && loading ? <SkeletonRows /> : null}
            {data ? (
              visiveis.length ? (
                <Card className="overflow-x-auto">
                  <div className="min-w-[1040px]">
                    <div className={`${GRID} border-b border-zinc-200 px-4 py-2.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:border-white/10`}>
                      <span>Conta</span>
                      <span>% do investimento no dia</span>
                      {OFFERS.map((o) => <span key={o.id} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-sm ${o.dot}`} />{o.label}</span>)}
                      <span className="text-right">Conta · 3 dias</span>
                    </div>
                    <div className="divide-y divide-zinc-200 dark:divide-white/10">
                      {visiveis.map((account) => {
                        const cli = clientes.get(account.id);
                        const target = cli?.cpaTarget ?? null;
                        const wants = wantsOf(account.id);
                        const accTone: Tone = account.cpa == null ? "off" : cpaTone(account.cpa, target);
                        return (
                          <div key={account.id} className={`${GRID} relative px-4 py-3 transition-colors hover:bg-zinc-50 dark:hover:bg-white/[0.03]`}>
                            {isAcima(account, target) ? <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-red-500" /> : null}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <a href={adsManagerUrl(account.id)} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" className="truncate font-semibold hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                                  {account.name} <span className="text-xs text-zinc-400">↗</span>
                                </a>
                                {cli?.priority === "inauguracao" ? <span className="shrink-0 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 uppercase dark:text-orange-300">Inauguração</span> : null}
                                <button
                                  type="button"
                                  onClick={() => void scan(account.id)}
                                  disabled={busy}
                                  title="Ler só esta conta de novo"
                                  aria-label={`Ler ${account.name} de novo`}
                                  className={`shrink-0 text-zinc-400 hover:text-blue-600 disabled:opacity-40 ${rescanningId === account.id ? "animate-spin" : ""}`}
                                >↻</button>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                                <span>{cli?.responsible ?? "Sem responsável"}</span>
                                <span>· ideal {target != null ? fmtBRL(target) : "—"}</span>
                                {account.pending.length ? (
                                  <button type="button" onClick={() => goNomenclatura(account.name)} className="font-semibold text-amber-700 hover:underline dark:text-amber-300">
                                    · {account.pending.length} fora do nome →
                                  </button>
                                ) : null}
                              </div>
                              {account.metricsError ? <div className="mt-1 text-xs text-amber-700 dark:text-amber-300">Métricas indisponíveis</div> : null}
                            </div>
                            <DistBar account={account} />
                            {OFFERS.map((o) => (
                              <OfferCell key={o.id} metric={account.offers?.[o.id]} target={target} wants={wants ? wants[o.id] : null} />
                            ))}
                            <div className="text-right">
                              <Pill tone={accTone} title={TONE_TEXT[accTone]}>{account.cpa == null ? "—" : fmtBRL(account.cpa)}</Pill>
                              <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">{account.conversations == null ? "—" : `${fmtInt(account.conversations)} conv`}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </Card>
              ) : (
                <Card className="flex flex-col items-center gap-2 p-10 text-center text-sm text-zinc-500">
                  {doResp.length === 0 ? (
                    <span>Nenhuma conta ativa da carteira para este responsável.</span>
                  ) : (
                    <>
                      <span className="text-base font-semibold text-zinc-800 dark:text-zinc-100">{filtro === "acima" ? "Nenhuma oferta acima do ideal 🎉" : "Nada encontrado"}</span>
                      {q || filtro !== "todas" ? <Btn small onClick={() => { setQ(""); setFiltro("todas"); }}>Limpar filtros</Btn> : null}
                    </>
                  )}
                </Card>
              )
            ) : null}
            {data && visiveis.length ? <p className="text-xs text-zinc-500">Mostrando {visiveis.length} de {counts.todas} conta(s).</p> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
