"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Btn, Card, Pill, fmtBRL, fmtInt } from "@/components/estrategia/ui";
import { cpaTone, type Tone } from "@/lib/estrategia/calc";
import { loadClientes, loadOfferFlags, matchesResp, saveOfferFlags, type Cliente, type OfferFlags } from "@/components/estrategia/use-carteira";

// Dez/2026: aba Ofertas redesenhada com técnicas de UX/UI —
// 1) resumo no topo que também serve de filtro (hierarquia visual + atalho pro que precisa de ação);
// 2) uma linha por conta, ofertas lado a lado (leitura em "Z", comparação rápida);
// 3) cor do CPA comparada ao CPA ideal da ficha, sempre com texto junto (acessível, não depende só da cor);
// 4) barra de distribuição do investimento de hoje (Geral/Promo/Exame) em vez de três porcentagens soltas;
// 5) sugestões de nome escondidas até abrir a conta (revelação progressiva) e confirmação em 2 cliques, sem popup do navegador;
// 6) busca (atalho "/"), ordenação, filtro de Responsável respeitado, esqueleto de carregamento e aviso que some sozinho.

type OfferKind = "geral" | "promo" | "exame";
type PendingAdset = { id: string; name: string; campaignName: string | null; managerUrl: string; suggestedKind: OfferKind; suggestedName: string };
type OfferMetric = { spend: number; conversations: number; cpa: number | null; todaySpend: number; investmentPercentage: number | null };
type OfferAccount = {
  id: string;
  name: string;
  spend: number | null;
  conversations: number | null;
  cpa: number | null;
  todaySpend: number | null;
  offers: Record<OfferKind, OfferMetric> | null;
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

type Filtro = "todas" | "acima" | "pendencias" | "semExame";
type Ordem = "pior" | "pendencias" | "hoje" | "nome";

const OFFERS: Array<{ id: OfferKind; label: string; bar: string; dot: string }> = [
  { id: "geral", label: "Geral", bar: "bg-blue-500", dot: "bg-blue-500" },
  { id: "promo", label: "Promo", bar: "bg-violet-500", dot: "bg-violet-500" },
  { id: "exame", label: "Exame", bar: "bg-teal-500", dot: "bg-teal-500" },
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

function pct(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 }).format(value);
}

// Pior oferta da conta em relação ao ideal (R$ acima). Sem ideal = não entra na conta de "acima".
function worstExcess(account: OfferAccount, target: number | null): number | null {
  if (target == null || !account.offers) return null;
  let worst: number | null = null;
  for (const { id } of OFFERS) {
    const m = account.offers[id];
    if (!m || m.spend <= 0) continue;
    // Gastou e não teve conversa = pior caso possível.
    const excess = m.cpa == null ? m.spend : m.cpa - target;
    worst = worst == null ? excess : Math.max(worst, excess);
  }
  return worst;
}

function isAcima(account: OfferAccount, target: number | null) {
  const w = worstExcess(account, target);
  return w != null && w > 0;
}

function semExame(account: OfferAccount) {
  return account.examExpected && !account.hasActiveExam;
}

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

function Stat({ label, value, hint, tone, active, onClick }: { label: string; value: number | string; hint: string; tone: "neutral" | "bad" | "warn" | "info"; active: boolean; onClick: () => void }) {
  const accent = {
    neutral: "text-zinc-900 dark:text-white",
    bad: "text-red-600 dark:text-red-300",
    warn: "text-amber-600 dark:text-amber-300",
    info: "text-blue-700 dark:text-blue-300",
  }[tone];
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

function DistBar({ account }: { account: OfferAccount }) {
  const total = account.todaySpend ?? 0;
  if (!account.offers || total <= 0) {
    return <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-white/5" title="Sem investimento hoje" />;
  }
  const label = OFFERS.map(({ id, label: l }) => `${l} ${pct(account.offers?.[id].investmentPercentage ?? 0)}`).join(" · ");
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-white/5" role="img" aria-label={`Investimento de hoje: ${label}`} title={label}>
      {OFFERS.map(({ id, bar }) => {
        const share = account.offers?.[id].investmentPercentage ?? 0;
        return share > 0 ? <div key={id} className={bar} style={{ width: `${share * 100}%` }} /> : null;
      })}
    </div>
  );
}

function OfferCell({ metric, target, kind, account, onToggleExam, savingExam }: {
  metric: OfferMetric | undefined;
  target: number | null;
  kind: OfferKind;
  account: OfferAccount;
  onToggleExam: () => void;
  savingExam: boolean;
}) {
  if (kind === "exame" && !account.examExpected) {
    return (
      <div className="text-xs text-zinc-400">
        Não anuncia
        <button type="button" onClick={onToggleExam} disabled={savingExam} className="ml-1 font-semibold text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300">
          {savingExam ? "salvando…" : "reativar"}
        </button>
      </div>
    );
  }
  if (!metric || metric.spend <= 0) {
    if (kind === "exame" && semExame(account)) {
      return (
        <div className="text-xs">
          <span className="font-semibold text-amber-700 dark:text-amber-300">Sem Exame ativo</span>
          <button type="button" onClick={onToggleExam} disabled={savingExam} className="mt-0.5 block text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline disabled:opacity-50 dark:hover:text-white">
            {savingExam ? "salvando…" : "não anuncia Exame?"}
          </button>
        </div>
      );
    }
    return <span className="text-xs text-zinc-400">Não rodou</span>;
  }
  const tone: Tone = metric.cpa == null ? (target != null ? "bad" : "off") : cpaTone(metric.cpa, target);
  return (
    <div>
      <Pill tone={tone} title={metric.cpa == null ? "Gastou e não teve conversa" : TONE_TEXT[tone]}>
        {metric.cpa == null ? "sem conversa" : fmtBRL(metric.cpa)}
      </Pill>
      <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
        {fmtInt(metric.conversations)} conv · {fmtBRL(metric.todaySpend)} hoje
      </div>
    </div>
  );
}

function SkeletonRows() {
  return (
    <Card className="divide-y divide-zinc-200 dark:divide-white/10" aria-busy="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="grid animate-pulse grid-cols-[1.6fr_1fr_repeat(3,0.9fr)_0.7fr] items-center gap-4 px-4 py-4">
          <div className="space-y-2"><div className="h-3.5 w-40 rounded bg-zinc-200 dark:bg-white/10" /><div className="h-2.5 w-24 rounded bg-zinc-100 dark:bg-white/5" /></div>
          <div className="h-2 rounded-full bg-zinc-200 dark:bg-white/10" />
          {[0, 1, 2].map((k) => <div key={k} className="h-5 w-20 rounded bg-zinc-200 dark:bg-white/10" />)}
          <div className="h-5 w-16 rounded bg-zinc-200 dark:bg-white/10" />
        </div>
      ))}
    </Card>
  );
}

export function OfertasPage() {
  const { ui } = useEstr();
  const [data, setData] = useState<ScanResult | null>(null);
  const [clientes, setClientes] = useState<Map<string, Cliente>>(new Map());
  const [loading, setLoading] = useState(false);
  const [rescanningId, setRescanningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(0);
  const [bulkFailures, setBulkFailures] = useState<Array<{ accountName: string; adsetName: string; error: string }>>([]);
  const [savingExamId, setSavingExamId] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [ordem, setOrdem] = useState<Ordem>("pior");
  const [q, setQ] = useState("");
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
          const changedIds = new Set<string>([
            ...(result.accounts as OfferAccount[]).map((item) => item.id),
            ...(result.failed as Array<{ id: string }>).map((item) => item.id),
          ]);
          return {
            ...current,
            accounts: [...current.accounts.filter((item) => !changedIds.has(item.id)), ...(result.accounts as OfferAccount[])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
            failed: [...current.failed.filter((item) => !changedIds.has(item.id)), ...(result.failed as ScanResult["failed"])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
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

  useEffect(() => {
    void scan();
    loadClientes()
      .then((list) => setClientes(new Map(list.map((c) => [c.id, c]))))
      .catch(() => undefined); // sem a ficha a tela funciona, só sem CPA ideal e sem filtro de responsável
  }, [scan]);

  // Aviso de sucesso some sozinho depois de 6 s.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // Confirmação em 2 cliques: desarma sozinha em 5 s.
  useEffect(() => {
    if (!confirmAll) return;
    const t = setTimeout(() => setConfirmAll(false), 5000);
    return () => clearTimeout(t);
  }, [confirmAll]);

  // Atalho "/" foca a busca.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        buscaRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const targetOf = useCallback((id: string) => clientes.get(id)?.cpaTarget ?? null, [clientes]);

  // Contas do responsável escolhido no cabeçalho (antes esse filtro não valia nesta aba).
  const doResp = useMemo(
    () => (data?.accounts ?? []).filter((a) => matchesResp(ui.resp, clientes.get(a.id)?.responsible ?? null)),
    [data, clientes, ui.resp],
  );

  const counts = useMemo(() => ({
    todas: doResp.length,
    acima: doResp.filter((a) => isAcima(a, targetOf(a.id))).length,
    pendencias: doResp.reduce((s, a) => s + a.pending.length, 0),
    contasPendentes: doResp.filter((a) => a.pending.length > 0).length,
    semExame: doResp.filter(semExame).length,
  }), [doResp, targetOf]);

  const visiveis = useMemo(() => {
    const termo = q.trim().toLocaleLowerCase("pt-BR");
    const list = doResp.filter((a) => {
      if (filtro === "acima" && !isAcima(a, targetOf(a.id))) return false;
      if (filtro === "pendencias" && a.pending.length === 0) return false;
      if (filtro === "semExame" && !semExame(a)) return false;
      if (!termo) return true;
      const resp = clientes.get(a.id)?.responsible ?? "";
      return a.name.toLocaleLowerCase("pt-BR").includes(termo) || resp.toLocaleLowerCase("pt-BR").includes(termo) ||
        a.pending.some((p) => p.name.toLocaleLowerCase("pt-BR").includes(termo));
    });
    const byName = (x: OfferAccount, y: OfferAccount) => x.name.localeCompare(y.name, "pt-BR");
    return [...list].sort((x, y) => {
      if (ordem === "nome") return byName(x, y);
      if (ordem === "pendencias") return y.pending.length - x.pending.length || byName(x, y);
      if (ordem === "hoje") return (y.todaySpend ?? 0) - (x.todaySpend ?? 0) || byName(x, y);
      const wx = worstExcess(x, targetOf(x.id));
      const wy = worstExcess(y, targetOf(y.id));
      if (wx == null && wy == null) return byName(x, y);
      if (wx == null) return 1;
      if (wy == null) return -1;
      return wy - wx || byName(x, y);
    });
  }, [doResp, filtro, ordem, q, clientes, targetOf]);

  const pendentesVisiveis = useMemo(() => doResp.flatMap((account) => account.pending.map((adset) => ({ account, adset }))), [doResp]);
  const lastRead = data?.scannedAt ? new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(data.scannedAt)) : null;
  const busy = loading || savingAll || !!savingId;

  function toggleOpen(id: string) {
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function renameAdset(accountId: string, adset: PendingAdset, name: string) {
    const key = `${accountId}:${adset.id}`;
    setSavingId(key);
    setError(null);
    setBulkFailures([]);
    try {
      const response = await fetch("/api/estrategia/ofertas/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId, adsetId: adset.id, name }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "Não foi possível alterar o conjunto.");
      setEditingId(null);
      setNotice(`Conjunto renomeado no Gerenciador: ${result.name}`);
      await scan(accountId);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingId(null);
    }
  }

  async function applyAllSuggestions() {
    if (!pendentesVisiveis.length) return;
    if (!confirmAll) {
      setConfirmAll(true);
      return;
    }
    setConfirmAll(false);
    const items = pendentesVisiveis.map(({ account, adset }) => ({
      accountId: account.id,
      adsetId: adset.id,
      expectedName: adset.name,
      name: adset.suggestedName,
      accountName: account.name,
      adsetName: adset.name,
    }));

    setSavingAll(true);
    setBulkProgress(0);
    setError(null);
    setNotice(null);
    setBulkFailures([]);
    try {
      const outcomes: Array<{ accountId: string; adsetId: string; expectedName: string; ok: boolean; error?: string }> = [];
      for (let start = 0; start < items.length; start += 50) {
        const batch = items.slice(start, start + 50);
        try {
          const response = await fetch("/api/estrategia/ofertas/rename/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: batch }),
          });
          const result = await response.json();
          if (!response.ok || result.error) throw new Error(result.error || "Não foi possível aplicar este lote.");
          outcomes.push(...(result.results as typeof outcomes));
          setBulkProgress(Math.min(start + batch.length, items.length));
        } catch (cause) {
          outcomes.push(...batch.map((item) => ({
            accountId: item.accountId,
            adsetId: item.adsetId,
            expectedName: item.expectedName,
            ok: false,
            error: `Este lote não foi concluído: ${(cause as Error).message}`,
          })));
          break;
        }
      }
      const applied = outcomes.filter((item) => item.ok);
      const failed = outcomes.filter((item) => !item.ok);
      const appliedKeys = new Set(applied.map((item) => `${item.accountId}:${item.adsetId}`));
      const labels = new Map(items.map((item) => [`${item.accountId}:${item.adsetId}`, item] as const));

      setData((current) => current ? {
        ...current,
        accounts: current.accounts.map((account) => ({
          ...account,
          pending: account.pending.filter((adset) => !appliedKeys.has(`${account.id}:${adset.id}`)),
        })),
      } : current);
      setNotice(
        applied.length
          ? `${applied.length} conjunto(s) renomeado(s). Clique em "Atualizar leitura" para recalcular as ofertas.${failed.length ? ` ${failed.length} falharam (detalhes abaixo).` : ""}`
          : "Nenhum conjunto foi renomeado. Veja os motivos abaixo.",
      );
      setBulkFailures(failed.map((item) => {
        const label = labels.get(`${item.accountId}:${item.adsetId}`);
        return { accountName: label?.accountName ?? item.accountId, adsetName: label?.adsetName ?? item.adsetId, error: item.error ?? "Não foi possível renomear o conjunto." };
      }));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingAll(false);
    }
  }

  async function setExamExpected(account: OfferAccount, expected: boolean) {
    setSavingExamId(account.id);
    setError(null);
    try {
      const all = await loadOfferFlags();
      const current: OfferFlags = all[account.id] ?? { exame: true };
      await saveOfferFlags({ ...all, [account.id]: { ...current, exame: expected } });
      setData((currentData) => currentData ? {
        ...currentData,
        accounts: currentData.accounts.map((item) => item.id === account.id ? { ...item, examExpected: expected } : item),
      } : currentData);
      setNotice(expected ? `${account.name}: voltou a monitorar Exame.` : `${account.name}: marcada como não anuncia Exame.`);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingExamId(null);
    }
  }

  const GRID = "grid grid-cols-[minmax(200px,1.6fr)_minmax(140px,1fr)_repeat(3,minmax(120px,0.9fr))_minmax(110px,0.7fr)] items-center gap-4";

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Ofertas"
        sub={data ? `CPA de ${dateLabel(data.range.cpa.since)} a ${dateLabel(data.range.cpa.until)} (2 dias + hoje) · distribuição do investimento de hoje${lastRead ? ` · lido às ${lastRead}` : ""}` : "Geral, Promo e Exame de cada conta, lado a lado"}
      >
        <Btn primary onClick={() => void scan()} disabled={busy}>
          {loading ? "Lendo contas…" : "Atualizar leitura"}
        </Btn>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        {/* Mensagens de estado no topo, sempre com o que fazer a seguir. */}
        {error ? (
          <Card className="flex items-start justify-between gap-3 border-red-500/30 p-3 text-sm text-red-700 dark:text-red-300">
            <span>Não foi possível concluir: {error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Fechar aviso" className="text-xs opacity-70 hover:opacity-100">✕</button>
          </Card>
        ) : null}
        {notice ? (
          <Card className="flex items-start justify-between gap-3 border-emerald-500/30 p-3 text-sm text-emerald-700 dark:text-emerald-300" >
            <span role="status">{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="text-xs opacity-70 hover:opacity-100">✕</button>
          </Card>
        ) : null}
        {bulkFailures.length ? (
          <Card className="max-h-60 divide-y divide-amber-500/20 overflow-y-auto border-amber-500/30 p-3 text-sm">
            <div className="flex items-center justify-between pb-2 font-semibold text-amber-800 dark:text-amber-200">
              <span>Conjuntos que não foram renomeados · {bulkFailures.length}</span>
              <button type="button" onClick={() => setBulkFailures([])} aria-label="Fechar lista" className="text-xs opacity-70 hover:opacity-100">✕</button>
            </div>
            {bulkFailures.map((item, index) => (
              <div key={`${item.accountName}:${item.adsetName}:${index}`} className="py-2">
                <div className="font-medium">{item.accountName} · {item.adsetName}</div>
                <div className="text-xs text-amber-700 dark:text-amber-300">{item.error}</div>
              </div>
            ))}
          </Card>
        ) : null}

        {/* 1) Resumo que também é filtro. */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Contas lidas" value={data ? counts.todas : "—"} hint="Ver todas" tone="neutral" active={filtro === "todas"} onClick={() => setFiltro("todas")} />
          <Stat label="Com oferta acima do ideal" value={data ? counts.acima : "—"} hint="Alguma oferta com CPA maior que o ideal" tone={counts.acima ? "bad" : "neutral"} active={filtro === "acima"} onClick={() => setFiltro(filtro === "acima" ? "todas" : "acima")} />
          <Stat label="Conjuntos sem oferta no nome" value={data ? counts.pendencias : "—"} hint={`Em ${counts.contasPendentes} conta(s) · precisam de nome`} tone={counts.pendencias ? "warn" : "neutral"} active={filtro === "pendencias"} onClick={() => setFiltro(filtro === "pendencias" ? "todas" : "pendencias")} />
          <Stat label="Contas sem Exame ativo" value={data ? counts.semExame : "—"} hint="Deveriam anunciar Exame" tone={counts.semExame ? "info" : "neutral"} active={filtro === "semExame"} onClick={() => setFiltro(filtro === "semExame" ? "todas" : "semExame")} />
        </div>

        {/* Faixa de ação em massa só aparece quando faz sentido. */}
        {pendentesVisiveis.length ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm">
            <div>
              <span className="font-semibold text-amber-800 dark:text-amber-200">{pendentesVisiveis.length} conjunto(s) ativo(s) sem GERAL, PROMO ou EXAME no nome.</span>
              <span className="ml-1 text-zinc-600 dark:text-zinc-400">Revise abrindo cada conta, ou aplique todas as sugestões de uma vez.</span>
            </div>
            <div className="flex items-center gap-2">
              {confirmAll ? <Btn small onClick={() => setConfirmAll(false)}>Cancelar</Btn> : null}
              <button
                type="button"
                onClick={() => void applyAllSuggestions()}
                disabled={busy}
                className={`inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  confirmAll ? "bg-red-600 text-white hover:bg-red-700" : "bg-amber-500 text-zinc-900 hover:bg-amber-400"
                }`}
              >
                {savingAll ? `Renomeando ${bulkProgress}/${pendentesVisiveis.length}…` : confirmAll ? `Confirmar: renomear ${pendentesVisiveis.length} no Gerenciador` : "Aplicar todas as sugestões"}
              </button>
            </div>
          </div>
        ) : null}

        {/* Contas que a Meta não respondeu: recolhido, com tentar de novo por conta. */}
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
                    <Btn small onClick={() => void scan(item.id)} disabled={rescanningId === item.id || busy}>{rescanningId === item.id ? "Lendo…" : "Tentar de novo"}</Btn>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 2) Barra de ferramentas: busca, ordem, legenda. */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 sm:w-72 dark:border-white/10 dark:bg-[#14223F]">
            <span className="text-zinc-400"><IconSearch /></span>
            <input
              ref={buscaRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Pesquisar conta, responsável ou conjunto…  ( / )"
              aria-label="Pesquisar conta, responsável ou conjunto"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400"
            />
            {q ? <button type="button" onClick={() => setQ("")} aria-label="Limpar pesquisa" className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">✕</button> : null}
          </label>
          <select aria-label="Ordenar" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]">
            <option value="pior">Ordenar: pior oferta primeiro</option>
            <option value="pendencias">Ordenar: mais conjuntos sem nome</option>
            <option value="hoje">Ordenar: maior investimento hoje</option>
            <option value="nome">Ordenar: nome</option>
          </select>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-zinc-500">
            {OFFERS.map((o) => (
              <span key={o.id} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${o.dot}`} />{o.label}</span>
            ))}
            <button type="button" onClick={() => setShowHelp(!showHelp)} aria-expanded={showHelp} className="font-semibold text-blue-700 hover:underline dark:text-blue-300">
              {showHelp ? "Fechar ajuda" : "Como ler esta tela"}
            </button>
          </div>
        </div>

        {showHelp ? (
          <Card className="grid gap-3 p-4 text-sm text-zinc-600 sm:grid-cols-3 dark:text-zinc-300">
            <div>
              <div className="mb-1 font-semibold text-zinc-900 dark:text-white">CPA de cada oferta</div>
              Últimos 2 dias + hoje, comparado ao CPA ideal da ficha do cliente:
              <div className="mt-2 flex flex-wrap gap-1.5"><Pill tone="ok">dentro do ideal</Pill><Pill tone="warn">até R$ 2 acima</Pill><Pill tone="bad">mais de R$ 2 acima</Pill><Pill tone="off">sem ideal na ficha</Pill></div>
            </div>
            <div>
              <div className="mb-1 font-semibold text-zinc-900 dark:text-white">Barra de investimento</div>
              Mostra quanto do investimento de <b>hoje</b> foi pra Geral, Promo e Exame. Passe o mouse na barra para ver as porcentagens.
            </div>
            <div>
              <div className="mb-1 font-semibold text-zinc-900 dark:text-white">Sugestão de nome</div>
              Exame em qualquer parte do nome vira EXAME; multifocal, armação, boleto, crediário e qualidade viram GERAL; o resto vira PROMO. Aplicar muda o nome direto no Gerenciador.
            </div>
          </Card>
        ) : null}

        {/* 3) Tabela: uma linha por conta. */}
        {!data && loading ? <SkeletonRows /> : null}
        {data ? (
          visiveis.length ? (
            <Card className="overflow-x-auto">
              <div className="min-w-[900px]">
                <div className={`${GRID} border-b border-zinc-200 px-4 py-2.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:border-white/10`}>
                  <span>Conta</span>
                  <span>Investimento hoje</span>
                  {OFFERS.map((o) => <span key={o.id} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-sm ${o.dot}`} />{o.label}</span>)}
                  <span className="text-right">Conta · 3 dias</span>
                </div>
                <div className="divide-y divide-zinc-200 dark:divide-white/10">
                  {visiveis.map((account) => {
                    const cli = clientes.get(account.id);
                    const target = cli?.cpaTarget ?? null;
                    const isOpen = open.has(account.id);
                    const acima = isAcima(account, target);
                    const accTone: Tone = account.cpa == null ? "off" : cpaTone(account.cpa, target);
                    return (
                      <Fragment key={account.id}>
                        <div className={`${GRID} relative px-4 py-3 transition-colors hover:bg-zinc-50 dark:hover:bg-white/[0.03] ${isOpen ? "bg-zinc-50 dark:bg-white/[0.03]" : ""}`}>
                          {acima ? <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-red-500" /> : null}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-semibold" title={account.name}>{account.name}</span>
                              <button
                                type="button"
                                onClick={() => void scan(account.id)}
                                disabled={rescanningId === account.id || busy}
                                title="Ler só esta conta de novo"
                                aria-label={`Ler ${account.name} de novo`}
                                className={`shrink-0 text-zinc-400 hover:text-blue-600 disabled:opacity-40 ${rescanningId === account.id ? "animate-spin" : ""}`}
                              >↻</button>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                              <span>{cli?.responsible ?? "Sem responsável"}</span>
                              <span>· ideal {target != null ? fmtBRL(target) : "—"}</span>
                              {account.pending.length ? (
                                <button type="button" onClick={() => toggleOpen(account.id)} aria-expanded={isOpen} className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300">
                                  · {account.pending.length} sem nome <Chevron open={isOpen} />
                                </button>
                              ) : null}
                            </div>
                            {account.metricsError ? <div className="mt-1 text-xs text-amber-700 dark:text-amber-300">Métricas indisponíveis</div> : null}
                          </div>
                          <div>
                            <DistBar account={account} />
                            <div className="mt-1 text-xs font-medium tabular-nums">{account.todaySpend == null ? "—" : fmtBRL(account.todaySpend)}</div>
                          </div>
                          {OFFERS.map((o) => (
                            <OfferCell
                              key={o.id}
                              kind={o.id}
                              metric={account.offers?.[o.id]}
                              target={target}
                              account={account}
                              savingExam={savingExamId === account.id}
                              onToggleExam={() => void setExamExpected(account, !account.examExpected)}
                            />
                          ))}
                          <div className="text-right">
                            <Pill tone={accTone} title={TONE_TEXT[accTone]}>{account.cpa == null ? "—" : fmtBRL(account.cpa)}</Pill>
                            <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">{account.conversations == null ? "—" : `${fmtInt(account.conversations)} conv`}</div>
                          </div>
                        </div>

                        {/* Revelação progressiva: sugestões só quando a conta é aberta. */}
                        {isOpen && account.pending.length ? (
                          <div className="border-l-4 border-amber-500 bg-amber-500/5 px-4 py-3">
                            <ul className="space-y-2">
                              {account.pending.map((adset) => {
                                const key = `${account.id}:${adset.id}`;
                                const editing = editingId === key;
                                return (
                                  <li key={adset.id} className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-[#0D1830]">
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                      <div className="min-w-0 flex-1">
                                        <div className="break-words text-sm font-medium">{adset.name}</div>
                                        {adset.campaignName ? <div className="mt-0.5 break-words text-xs text-zinc-500">Campanha: {adset.campaignName}</div> : null}
                                        {!editing ? (
                                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                                            <span className="text-zinc-500">Vai ficar:</span>
                                            <code className="rounded bg-zinc-100 px-1.5 py-0.5 break-all dark:bg-white/5">{adset.suggestedName}</code>
                                          </div>
                                        ) : null}
                                      </div>
                                      <a href={adset.managerUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Abrir no Gerenciador ↗</a>
                                    </div>
                                    {editing ? (
                                      <div className="mt-2 flex flex-wrap gap-2">
                                        <input
                                          autoFocus
                                          value={editName}
                                          onChange={(event) => setEditName(event.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter" && editName.trim()) void renameAdset(account.id, adset, editName);
                                            if (e.key === "Escape") setEditingId(null);
                                          }}
                                          aria-label={`Novo nome para ${adset.name}`}
                                          className="h-8 min-w-[220px] flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]"
                                        />
                                        <Btn primary small onClick={() => void renameAdset(account.id, adset, editName)} disabled={savingId === key || savingAll || !editName.trim()}>{savingId === key ? "Salvando…" : "Salvar (Enter)"}</Btn>
                                        <Btn small onClick={() => setEditingId(null)} disabled={savingId === key || savingAll}>Cancelar (Esc)</Btn>
                                      </div>
                                    ) : (
                                      <div className="mt-2 flex flex-wrap gap-2">
                                        <Btn primary small onClick={() => void renameAdset(account.id, adset, adset.suggestedName)} disabled={!!savingId || savingAll}>
                                          {savingId === key ? "Aplicando…" : `Aplicar ${adset.suggestedKind.toUpperCase()}`}
                                        </Btn>
                                        <Btn small onClick={() => { setEditingId(key); setEditName(adset.suggestedName); }} disabled={!!savingId || savingAll}>Editar antes</Btn>
                                      </div>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ) : null}
                      </Fragment>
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
                  <span className="text-base font-semibold text-zinc-800 dark:text-zinc-100">
                    {filtro === "acima" ? "Nenhuma oferta acima do ideal 🎉" : filtro === "pendencias" ? "Todos os conjuntos já têm oferta no nome ✅" : filtro === "semExame" ? "Todas as contas que anunciam Exame estão com Exame ativo ✅" : "Nada encontrado"}
                  </span>
                  {(q || filtro !== "todas") ? <Btn small onClick={() => { setQ(""); setFiltro("todas"); }}>Limpar filtros</Btn> : null}
                </>
              )}
            </Card>
          )
        ) : null}
        {data && visiveis.length ? <p className="text-xs text-zinc-500">Mostrando {visiveis.length} de {counts.todas} conta(s).</p> : null}
      </div>
    </div>
  );
}
