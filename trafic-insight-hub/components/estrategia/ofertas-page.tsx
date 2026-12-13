"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Btn, Card, fmtBRL } from "@/components/estrategia/ui";
import { cpaTone, type Tone } from "@/lib/estrategia/calc";
import { loadClientes, loadOfferFlags, matchesResp, saveOfferFlags, type Cliente, type OfferFlags } from "@/components/estrategia/use-carteira";
import { OfertasNomenclatura, type PendingAdset } from "@/components/estrategia/ofertas-nomenclatura";
import { anunciaExame, colunaAtiva, colunasCobradas, faltandoNaLeitura, type ColunaOferta } from "@/lib/offers/obrigatorias";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Dez/2026: aba Ofertas — objetivo é ver quais ofertas estão ATIVAS em cada conta. Duas telas:
//   • Visão das ofertas: Conta | GERAL (Geral + Inauguração) | PROMO | EXAME (com a chave "cobrar").
//     Cada célula: "46% · R$ 16,25" (parte do investimento de hoje · CPA dos últimos 2 dias + hoje) quando há conjunto
//     ativo; "✕ Inativa · R$ 38,37" quando não há (o CPA é o que rodou no período). Vermelho = oferta cobrada e inativa.
//     Filtros: prioridade e contas sem geral / sem promo / sem exame. "Avisar gestor" manda no WhatsApp dele.
//   • Nomenclatura: ajuste dos nomes dos conjuntos fora da regra (components/estrategia/ofertas-nomenclatura).
// Abre com a ÚLTIMA LEITURA GUARDADA no banco (instantâneo); a Meta só é lida no botão "Atualizar leitura" ou no ↻.

type OfferKind = "geral" | "promo" | "exame" | "inauguracao";
type OfferMetric = { spend: number; conversations: number; cpa: number | null; todaySpend: number; investmentPercentage: number | null };
type OfferAccount = {
  id: string;
  name: string;
  todaySpend: number | null;
  offers: Partial<Record<OfferKind, OfferMetric>> | null;
  pending: PendingAdset[];
  metricsError: string | null;
  activeCount?: Partial<Record<OfferKind, number>>; // leituras antigas (antes de dez/2026) não têm
  scheduledCount?: Partial<Record<OfferKind, number>>; // conjuntos programados (começam depois) — contam como ativos
  ran15?: Partial<Record<OfferKind, number>> | null; // gasto de cada oferta nos últimos 15 dias
};
type ScanResult = {
  range: { cpa: { since: string; until: string }; investment: { since: string; until: string } };
  scannedAt: string;
  accounts: OfferAccount[];
  failed: Array<{ id: string; name: string; error: string }>;
};

type Aba = "visao" | "nomenclatura";
type Filtro = "todas" | "sem_geral" | "sem_promo" | "sem_exame" | "desequilibrio";
// Dez/2026: distribuição equilibrada do investimento de hoje entre as ofertas ativas — nenhuma acima de 60%, nenhuma abaixo de 10%
const MAX_SHARE = 0.6;
const MIN_SHARE = 0.1;
// GERAL + INAUGURACAO somados (mesma coluna)
const somaCol = (r: Partial<Record<OfferKind, number>> | null | undefined, col: ColunaOferta) =>
  r == null ? null : col === "geral" ? (r.geral ?? 0) + (r.inauguracao ?? 0) : (r[col] ?? 0);
const PRIORIDADES: Array<{ id: string; label: string }> = [
  { id: "", label: "Todas as prioridades" },
  { id: "inauguracao", label: "Inauguração" },
  { id: "critica", label: "Crítica" },
  { id: "alta", label: "Alta" },
  { id: "media", label: "Média" },
  { id: "baixa", label: "Baixa" },
  { id: "__none", label: "Sem prioridade" },
];
const COLS: Array<{ id: ColunaOferta; label: string; dot: string }> = [
  { id: "geral", label: "Geral / Inauguração", dot: "bg-blue-500" },
  { id: "promo", label: "Promo", dot: "bg-violet-500" },
  { id: "exame", label: "Exame", dot: "bg-teal-500" },
];

// Leitura antiga (sem activeCount): considera ativa a oferta que gastou hoje, até a próxima leitura.
function ativa(a: OfferAccount, col: ColunaOferta): boolean {
  if (a.activeCount) return colunaAtiva(a.activeCount, col);
  return (metricOf(a, col)?.todaySpend ?? 0) > 0;
}

function dateLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}
const pct = (v: number) => new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 }).format(v);

// GERAL + INAUGURACAO somados numa coluna só.
function metricOf(a: OfferAccount, col: ColunaOferta): OfferMetric | null {
  const o = a.offers;
  if (!o) return null;
  if (col !== "geral") return o[col] ?? null;
  const g = o.geral;
  const i = o.inauguracao;
  if (!g && !i) return null;
  const spend = (g?.spend ?? 0) + (i?.spend ?? 0);
  const conversations = (g?.conversations ?? 0) + (i?.conversations ?? 0);
  return {
    spend,
    conversations,
    cpa: conversations > 0 ? spend / conversations : null,
    todaySpend: (g?.todaySpend ?? 0) + (i?.todaySpend ?? 0),
    investmentPercentage: g?.investmentPercentage == null && i?.investmentPercentage == null ? null : (g?.investmentPercentage ?? 0) + (i?.investmentPercentage ?? 0),
  };
}

function IconSearch() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

// Dez/2026: célula colorida — verde = ativa (% do investimento de hoje e o CPA colorido pelo ideal), vermelha = cobrada e sem conjunto ativo, cinza = sem conjunto ativo mas não cobrada nesta conta.
const CPA_PILL: Record<Tone, string> = {
  ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  bad: "bg-red-500/15 text-red-700 dark:text-red-300",
  info: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  off: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
};

function Cell({ active, metric, target, cobrada, inaugTag, children, rodou15, programada, foraDaFaixa }: {
  active: boolean;
  metric: OfferMetric | null;
  target: number | null;
  cobrada: boolean;
  inaugTag?: boolean;
  rodou15?: boolean | null; // teve gasto nos últimos 15 dias (null = leitura antiga, não sabe)
  programada?: boolean; // só tem conjunto programado (começa depois)
  foraDaFaixa?: boolean; // % de hoje acima de 60% ou abaixo de 10%
  children?: ReactNode; // a chave do Exame, no fim da célula
}) {
  const cpa = metric && metric.spend > 0 ? (metric.cpa == null ? "sem conversa" : fmtBRL(metric.cpa)) : null;
  const share = metric?.investmentPercentage ?? 0;
  if (active) {
    const tone: Tone = !metric || metric.spend <= 0 ? "off" : metric.cpa == null ? (target != null ? "bad" : "off") : cpaTone(metric.cpa, target);
    return (
      <div className="flex items-center gap-2 rounded-lg bg-emerald-500/8 px-2.5 py-1.5 ring-1 ring-emerald-500/25">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span className="text-[10px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">● Ativa</span>
            <span
              className={`text-sm font-extrabold ${foraDaFaixa ? "rounded bg-amber-500/20 px-1 text-amber-700 dark:text-amber-300" : ""}`}
              title={foraDaFaixa ? "Fora do equilíbrio: o ideal é nenhuma oferta acima de 60% nem abaixo de 10% do investimento do dia" : "Parte do investimento de hoje"}
            >
              {pct(share)}
            </span>
            <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${CPA_PILL[tone]}`} title="CPA dos últimos 2 dias + hoje">{cpa ?? "sem gasto"}</span>
            {inaugTag ? <span className="rounded bg-orange-500/15 px-1 text-[10px] font-bold text-orange-700 uppercase dark:text-orange-300">Inaug.</span> : null}
            {programada ? <span className="rounded bg-sky-500/15 px-1 text-[10px] font-bold text-sky-700 uppercase dark:text-sky-300" title="Conjunto programado pra começar depois — conta como ativo">🕒 Programada</span> : null}
          </div>
        </div>
        {children}
      </div>
    );
  }
  // Dez/2026: inativa em 2 tipos — DESLIGADA (rodou nos últimos 15 dias, alguém desligou) × SEM ANÚNCIOS há 15 dias
  const desligada = rodou15 === true;
  const semAnuncios = rodou15 === false;
  const cor = !cobrada
    ? "bg-zinc-500/5 ring-zinc-500/15"
    : desligada
      ? "bg-amber-500/10 ring-amber-500/35"
      : "bg-red-500/10 ring-red-500/30";
  const corTxt = !cobrada ? "text-zinc-400" : desligada ? "text-amber-700 dark:text-amber-300" : "text-red-700 dark:text-red-300";
  const rotulo = desligada ? "⏸ Desligada" : semAnuncios ? "✕ Sem anúncios há 15 dias" : cobrada ? "✕ Inativa" : "Inativa";
  const dica = desligada
    ? "Rodou nos últimos 15 dias, mas está desligada agora"
    : semAnuncios
      ? "Nenhum anúncio dessa oferta rodou nos últimos 15 dias"
      : cobrada
        ? "Oferta cobrada sem nenhum conjunto ativo"
        : "Sem conjunto ativo (não é cobrada nesta conta)";
  return (
    <div className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 ring-1 ${cor}`} title={dica}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 tabular-nums">
        <span className={`text-[11px] font-extrabold tracking-wide uppercase ${corTxt}`}>{rotulo}</span>
        {cpa ? <span className="text-xs text-zinc-500" title="CPA do que rodou nos últimos 2 dias + hoje">· {cpa}</span> : null}
      </div>
      {children}
    </div>
  );
}

function SkeletonRows() {
  return (
    <Card className="divide-y divide-zinc-200 dark:divide-white/10" aria-busy="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="grid animate-pulse grid-cols-[1.6fr_repeat(3,1fr)] items-center gap-4 px-4 py-4">
          <div className="space-y-2"><div className="h-3.5 w-40 rounded bg-zinc-200 dark:bg-white/10" /><div className="h-2.5 w-24 rounded bg-zinc-100 dark:bg-white/5" /></div>
          {[0, 1, 2].map((k) => <div key={k} className="h-4 w-28 rounded bg-zinc-200 dark:bg-white/10" />)}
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
  const [loading, setLoading] = useState(true); // começa carregando a leitura guardada
  const [rescanningId, setRescanningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [prioridade, setPrioridade] = useState("");
  const [q, setQ] = useState("");
  const [nomQuery, setNomQuery] = useState("");
  const [savingExame, setSavingExame] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<Set<string>>(new Set()); // contas marcadas pra avisar o gestor
  const [sendingMany, setSendingMany] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const buscaRef = useRef<HTMLInputElement>(null);

  const [progresso, setProgresso] = useState<string | null>(null);
  const scan = useCallback(async (accountId?: string) => {
    // Lê a resposta com segurança: se a Vercel estourar o tempo, ela devolve uma página de erro (não JSON).
    const post = async (body: Record<string, unknown>) => {
      const response = await fetch("/api/estrategia/ofertas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
      const raw = await response.text();
      let result: Record<string, unknown>;
      try {
        result = JSON.parse(raw);
      } catch {
        throw new Error(response.status === 504 || /timeout|An error occurred/i.test(raw) ? "A leitura demorou demais e o servidor cortou. Tente de novo." : `Resposta inesperada do servidor (${response.status}).`);
      }
      if (!response.ok || result.error) throw new Error(String(result.error || "Não foi possível ler as ofertas."));
      return result;
    };
    const mesclar = (result: ScanResult) =>
      setData((current) => {
        if (!current) return result;
        const changedIds = new Set<string>([...result.accounts.map((i) => i.id), ...result.failed.map((i) => i.id)]);
        return {
          ...current,
          accounts: [...current.accounts.filter((i) => !changedIds.has(i.id)), ...result.accounts].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
          failed: [...current.failed.filter((i) => !changedIds.has(i.id)), ...result.failed].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
        };
      });
    if (accountId) setRescanningId(accountId);
    else setLoading(true);
    setError(null);
    try {
      if (accountId) {
        mesclar((await post({ accountId })) as unknown as ScanResult);
      } else {
        // Dez/2026: carteira toda em lotes de 6 contas (inteira passava dos 60 s da Vercel)
        const { ids } = (await post({ listar: true })) as unknown as { ids: string[] };
        const LOTE = 6;
        for (let i = 0; i < ids.length; i += LOTE) {
          setProgresso(`Lendo ${Math.min(i + LOTE, ids.length)}/${ids.length}…`);
          const r = (await post({ accountIds: ids.slice(i, i + LOTE), reset: i === 0 })) as unknown as ScanResult;
          if (i === 0) {
            setData(r);
            setSent(new Set());
          } else mesclar(r);
        }
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
      setRescanningId(null);
      setProgresso(null);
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

  // Filtro "Responsável" do cabeçalho vale nas duas telas.
  const doResp = useMemo(() => (data?.accounts ?? []).filter((a) => matchesResp(ui.resp, clientes.get(a.id)?.responsible ?? null)), [data, clientes, ui.resp]);

  const linhas = useMemo(
    () =>
      doResp.map((a) => {
        const c = clientes.get(a.id);
        const f = flags?.[a.id];
        const cobradas = new Set(colunasCobradas(c?.priority, f));
        const missing = a.activeCount
          ? faltandoNaLeitura(a.activeCount, c?.priority, f)
          : colunasCobradas(c?.priority, f).filter((col) => !ativa(a, col)); // leitura antiga: pelo gasto de hoje
        // distribuição: entre as colunas ATIVAS (pelo menos 2), alguma acima de 60% ou abaixo de 10% do investimento de hoje
        const ativasCols = (["geral", "promo", "exame"] as ColunaOferta[]).filter((col) => ativa(a, col));
        const share = (col: ColunaOferta) => metricOf(a, col)?.investmentPercentage ?? 0;
        const fora = new Set(
          c?.priority !== "inauguracao" && ativasCols.length >= 2 && (a.todaySpend ?? 0) > 0
            ? ativasCols.filter((col) => share(col) > MAX_SHARE || share(col) < MIN_SHARE)
            : [],
        );
        return { a, c, f, cobradas, missing, fora };
      }),
    [doResp, clientes, flags],
  );

  const doPrio = useMemo(
    () => linhas.filter(({ c }) => !prioridade || (prioridade === "__none" ? !c?.priority : c?.priority === prioridade)),
    [linhas, prioridade],
  );
  const counts = useMemo(() => ({
    sem_geral: doPrio.filter((l) => l.missing.includes("geral")).length,
    sem_promo: doPrio.filter((l) => l.missing.includes("promo")).length,
    sem_exame: doPrio.filter((l) => l.missing.includes("exame")).length,
    desequilibrio: doPrio.filter((l) => l.fora.size > 0).length,
  }), [doPrio]);

  const visiveis = useMemo(() => {
    const termo = q.trim().toLocaleLowerCase("pt-BR");
    return doPrio
      .filter((l) => filtro === "todas" || (filtro === "desequilibrio" ? l.fora.size > 0 : l.missing.includes(filtro.replace("sem_", "") as ColunaOferta)))
      .filter((l) => !termo || l.a.name.toLocaleLowerCase("pt-BR").includes(termo) || (l.c?.responsible ?? "").toLocaleLowerCase("pt-BR").includes(termo))
      .sort((x, y) => y.missing.length - x.missing.length || x.a.name.localeCompare(y.a.name, "pt-BR"));
  }, [doPrio, filtro, q]);

  const readDay = data?.scannedAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(data.scannedAt)) : null;
  const todayDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const readIsOld = !!readDay && readDay !== todayDay;
  const lastRead = data?.scannedAt
    ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...(readIsOld ? { day: "2-digit", month: "2-digit" } : {}), hour: "2-digit", minute: "2-digit" }).format(new Date(data.scannedAt))
    : null;
  const busy = loading || !!rescanningId;
  const semAtivos = !!data && data.accounts.length > 0 && data.accounts.every((a) => !a.activeCount); // leitura antiga, antes deste formato
  const pendencias = doResp.reduce((s, a) => s + a.pending.length, 0);

  function goNomenclatura(query = "") {
    setNomQuery(query);
    setAba("nomenclatura");
  }

  function dropPending(done: Array<{ accountId: string; adsetId: string }>) {
    const keys = new Set(done.map((d) => `${d.accountId}:${d.adsetId}`));
    setData((cur) => cur ? { ...cur, accounts: cur.accounts.map((a) => ({ ...a, pending: a.pending.filter((p) => !keys.has(`${a.id}:${p.id}`)) })) } : cur);
  }

  async function toggleExame(id: string, value: boolean) {
    setSavingExame(id);
    setError(null);
    try {
      const latest = await loadOfferFlags(); // lê de novo antes de salvar (a ficha pode ter mudado)
      const merged = { ...latest, [id]: { exame: value, promo: true } };
      await saveOfferFlags(merged);
      setFlags(merged);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingExame(null);
    }
  }

  async function avisar(c: Cliente | undefined, a: OfferAccount) {
    setSending(a.id);
    setError(null);
    try {
      const r = await fetch("/api/estrategia/ofertas/avisar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: a.id }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      setSent((cur) => new Set(cur).add(a.id));
      setNotice(`Aviso enviado no WhatsApp de ${r.to ?? c?.responsible ?? "gestor"} (${a.name}).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(null);
    }
  }

  const selecionaveis = visiveis.filter((l) => l.missing.length > 0 && !!l.c?.responsible).map((l) => l.a.id);
  const todasMarcadas = selecionaveis.length > 0 && selecionaveis.every((id) => sel.has(id));
  function toggleSel(id: string) {
    setSel((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  function toggleTodas() {
    setSel((cur) => { const n = new Set(cur); if (todasMarcadas) selecionaveis.forEach((id) => n.delete(id)); else selecionaveis.forEach((id) => n.add(id)); return n; });
  }
  async function avisarSelecionadas() {
    const ids = [...sel];
    if (!ids.length) return;
    setSendingMany(true);
    setError(null);
    try {
      const r = await fetch("/api/estrategia/ofertas/avisar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountIds: ids }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      const results = (r.results ?? []) as Array<{ accountId: string; ok: boolean; error?: string }>;
      const ok = results.filter((x) => x.ok).map((x) => x.accountId);
      const bad = results.filter((x) => !x.ok);
      setSent((cur) => { const n = new Set(cur); ok.forEach((id) => n.add(id)); return n; });
      setSel(new Set(bad.map((x) => x.accountId))); // ficam marcadas só as que falharam
      if (ok.length) setNotice(`Aviso enviado: ${ok.length} conta(s) · gestor(es): ${(r.gestores ?? []).join(", ")}.`);
      if (bad.length) {
        const nome = (id: string) => data?.accounts.find((a) => a.id === id)?.name ?? id;
        setError(bad.map((x) => `${nome(x.accountId)}: ${x.error}`).join(" · "));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSendingMany(false);
    }
  }

  const GRID = "grid grid-cols-[minmax(230px,1.4fr)_repeat(3,minmax(200px,1fr))] items-center gap-3";
  const chip = (id: Filtro, label: string, n?: number) => (
    <button
      key={id}
      type="button"
      onClick={() => setFiltro(filtro === id ? "todas" : id)}
      aria-pressed={filtro === id}
      className={`h-9 rounded-lg border px-3 text-sm font-medium transition-colors ${
        filtro === id ? "border-blue-600 bg-blue-600 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"
      }`}
    >
      {label}{n != null ? <span className={`ml-1.5 tabular-nums ${filtro === id ? "" : n ? "font-bold text-red-600 dark:text-red-400" : "text-zinc-400"}`}>{n}</span> : null}
    </button>
  );

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Ofertas"
        sub={data ? `Ofertas ativas em cada conta · % do investimento de hoje · CPA de ${dateLabel(data.range.cpa.since)} a ${dateLabel(data.range.cpa.until)}${lastRead ? ` · leitura salva ${readIsOld ? "em" : "às"} ${lastRead}` : ""}` : "Ofertas ativas em cada conta"}
      >
        <Btn primary onClick={() => void scan()} disabled={busy}>{progresso ?? (loading ? "Lendo contas…" : "Atualizar leitura")}</Btn>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        <div role="tablist" aria-label="Telas de Ofertas" className="flex gap-1 border-b border-zinc-200 dark:border-white/10">
          {([{ id: "visao", label: "Visão das ofertas", badge: null }, { id: "nomenclatura", label: "Nomenclatura", badge: data ? pendencias : null }] as Array<{ id: Aba; label: string; badge: number | null }>).map((t) => (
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
        {(readIsOld || semAtivos) && !loading ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/5 px-4 py-2.5 text-sm text-blue-800 dark:text-blue-200">
            <span>{semAtivos ? "Leitura do formato antigo: por enquanto \"ativa\" = teve gasto hoje. Clique em Ler agora pra ver os conjuntos ativos de verdade." : `Você está vendo a leitura salva em ${lastRead}. Os números de hoje ainda não foram lidos.`}</span>
            <Btn small primary onClick={() => void scan()} disabled={busy}>Ler agora</Btn>
          </div>
        ) : null}

        {aba === "nomenclatura" ? (
          !data && loading ? <SkeletonRows /> : data ? (
            <OfertasNomenclatura
              key={nomQuery}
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

        {aba === "visao" ? (
          <>
            {/* Filtros: prioridade + contas sem cada oferta + busca */}
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Prioridade" value={prioridade} onChange={(e) => setPrioridade(e.target.value)} className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]">
                {PRIORIDADES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              {chip("sem_geral", "Sem geral", data ? counts.sem_geral : undefined)}
              {chip("sem_promo", "Sem promo", data ? counts.sem_promo : undefined)}
              {chip("sem_exame", "Sem exame", data ? counts.sem_exame : undefined)}
              {chip("desequilibrio", "% fora do equilíbrio", data ? counts.desequilibrio : undefined)}
              <label className="ml-auto flex h-9 w-full items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 sm:w-72 dark:border-white/10 dark:bg-[#14223F]">
                <span className="text-zinc-400"><IconSearch /></span>
                <input ref={buscaRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar conta ou responsável…  ( / )" aria-label="Pesquisar conta ou responsável" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400" />
                {q ? <button type="button" onClick={() => setQ("")} aria-label="Limpar pesquisa" className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">✕</button> : null}
              </label>
            </div>

            {sel.size ? (
              <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/40 bg-blue-600/10 px-4 py-2.5 text-sm backdrop-blur">
                <span className="font-semibold text-blue-800 dark:text-blue-200">{sel.size} conta(s) marcada(s) — cada gestor recebe uma mensagem só com as contas dele</span>
                <div className="flex items-center gap-2">
                  <Btn small onClick={() => setSel(new Set())} disabled={sendingMany}>Desmarcar</Btn>
                  <Btn small primary onClick={() => void avisarSelecionadas()} disabled={sendingMany}>{sendingMany ? "Enviando…" : `📲 Avisar gestores (${sel.size})`}</Btn>
                </div>
              </div>
            ) : null}

            {data?.failed.length ? (
              <div className="rounded-xl border border-amber-500/30 text-sm">
                <button type="button" onClick={() => setShowFailed(!showFailed)} aria-expanded={showFailed} className="flex w-full items-center justify-between px-4 py-2.5 font-medium text-amber-800 dark:text-amber-200">
                  <span>{data.failed.length} conta(s) não foram lidas pela Meta</span>
                  <span className="text-xs">{showFailed ? "fechar" : "ver"}</span>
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

            {!data && loading ? <SkeletonRows /> : null}
            {data ? (
              visiveis.length ? (
                <Card className="overflow-x-auto">
                  <div className="min-w-[920px]">
                    <div className={`${GRID} border-b border-zinc-200 px-4 py-2.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:border-white/10`}>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={todasMarcadas} onChange={toggleTodas} disabled={!selecionaveis.length} className="h-4 w-4 accent-blue-600 disabled:opacity-30" aria-label="Marcar todas as contas com oferta faltando" title="Marcar todas as contas com oferta faltando (desta lista)" />
                        Conta
                      </label>
                      {COLS.map((c) => (
                        <span key={c.id} className="flex items-center gap-1.5 px-2.5">
                          <span className={`h-2 w-2 rounded-sm ${c.dot}`} />{c.label}{c.id === "exame" ? <span className="ml-auto font-normal normal-case text-zinc-400">cobrar</span> : null}
                        </span>
                      ))}
                    </div>
                    <div className="divide-y divide-zinc-200 dark:divide-white/10">
                      {visiveis.map(({ a, c, f, cobradas, missing, fora }) => {
                        const inaug = c?.priority === "inauguracao";
                        const exameOn = anunciaExame(f);
                        return (
                          <div key={a.id} className={`${GRID} relative px-4 py-3 transition-colors hover:bg-zinc-50 dark:hover:bg-white/[0.03]`}>
                            {missing.length ? <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-r bg-red-500" /> : null}
                            <div className="flex min-w-0 items-start gap-2">
                              <input
                                type="checkbox"
                                checked={sel.has(a.id)}
                                onChange={() => toggleSel(a.id)}
                                disabled={!missing.length || !c?.responsible}
                                className="mt-1 h-4 w-4 shrink-0 accent-blue-600 disabled:opacity-20"
                                aria-label={`Marcar ${a.name} pra avisar o gestor`}
                                title={!missing.length ? "Nenhuma oferta faltando" : !c?.responsible ? "Conta sem responsável na ficha" : "Marcar pra avisar o gestor"}
                              />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <a href={adsManagerUrl(a.id)} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" className="truncate font-semibold hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                                  {a.name} <span className="text-xs text-zinc-400">↗</span>
                                </a>
                                {inaug ? <span className="shrink-0 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 uppercase dark:text-orange-300">Inauguração</span> : null}
                                <button
                                  type="button"
                                  onClick={() => void scan(a.id)}
                                  disabled={busy}
                                  title="Ler só esta conta de novo"
                                  aria-label={`Ler ${a.name} de novo`}
                                  className={`shrink-0 text-zinc-400 hover:text-blue-600 disabled:opacity-40 ${rescanningId === a.id ? "animate-spin" : ""}`}
                                >↻</button>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                                <span>{c?.responsible ?? "Sem responsável"}</span>
                                {a.pending.length ? (
                                  <button type="button" onClick={() => goNomenclatura(a.name)} className="font-semibold text-amber-700 hover:underline dark:text-amber-300">
                                    · {a.pending.length} fora do nome →
                                  </button>
                                ) : null}
                                {missing.length ? (
                                  <button
                                    type="button"
                                    onClick={() => void avisar(c, a)}
                                    disabled={sending === a.id || !c?.responsible}
                                    title={c?.responsible ? `Manda no WhatsApp de ${c.responsible} o que está faltando` : "Conta sem responsável na ficha"}
                                    className="font-semibold text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300"
                                  >
                                    · {sending === a.id ? "enviando…" : sent.has(a.id) ? "avisado ✓" : "📲 avisar gestor"}
                                  </button>
                                ) : null}
                              </div>
                              {a.metricsError ? <div className="mt-1 text-xs text-amber-700 dark:text-amber-300">Métricas indisponíveis</div> : null}
                            </div>
                            </div>
                            {COLS.map((col) => (
                              <Cell
                                key={col.id}
                                active={ativa(a, col.id)}
                                metric={metricOf(a, col.id)}
                                target={c?.cpaTarget ?? null}
                                cobrada={cobradas.has(col.id)}
                                inaugTag={col.id === "geral" && (a.activeCount?.inauguracao ?? 0) > 0}
                                rodou15={a.ran15 ? (somaCol(a.ran15, col.id) ?? 0) > 0 : null}
                                programada={(somaCol(a.scheduledCount, col.id) ?? 0) > 0 && (somaCol(a.scheduledCount, col.id) ?? 0) >= (somaCol(a.activeCount, col.id) ?? 0)}
                                foraDaFaixa={fora.has(col.id)}
                              >
                                {col.id === "exame" ? (
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={exameOn}
                                    aria-label={`Cobrar EXAME em ${a.name}`}
                                    disabled={inaug || savingExame === a.id || !flags}
                                    onClick={() => void toggleExame(a.id, !exameOn)}
                                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${exameOn && !inaug ? "bg-blue-600" : "bg-zinc-300 dark:bg-white/15"}`}
                                    title={inaug ? "Conta em Inauguração: só a Geral/Inauguração é cobrada" : exameOn ? "Cobrando Exame — clique se esta conta NÃO anuncia Exame" : "Não cobra Exame — clique pra voltar a cobrar"}
                                  >
                                    <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${exameOn && !inaug ? "translate-x-4" : "translate-x-0.5"}`} />
                                  </button>
                                ) : null}
                              </Cell>
                            ))}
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
                      <span className="text-base font-semibold text-zinc-800 dark:text-zinc-100">{filtro !== "todas" ? "Nenhuma conta nesse filtro ✅" : "Nada encontrado"}</span>
                      {q || filtro !== "todas" || prioridade ? <Btn small onClick={() => { setQ(""); setFiltro("todas"); setPrioridade(""); }}>Limpar filtros</Btn> : null}
                    </>
                  )}
                </Card>
              )
            ) : null}
            {data && visiveis.length ? (
              <p className="text-xs text-zinc-500">
                {visiveis.length} de {doResp.length} conta(s) · <b>46% · R$ 16,25</b> = parte do investimento de hoje · CPA dos últimos 2 dias + hoje (verde no ideal, amarelo até R$ 2 acima, vermelho acima) ·
                <b> ⏸ Desligada</b> (amarelo) = rodou nos últimos 15 dias e foi desligada · <b>✕ Sem anúncios há 15 dias</b> (vermelho) = nada dessa oferta rodou em 15 dias · % em destaque = fora do equilíbrio (acima de 60% ou abaixo de 10%) · <b>🕒 Programada</b> conta como ativa · conta em Inauguração é cobrada só pela Geral/Inauguração · clique no nome pra abrir o Gerenciador.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
