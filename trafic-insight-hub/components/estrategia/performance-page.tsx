"use client";

import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/estrategia/shell";
import { normId, useCarteira, type Linha } from "@/components/estrategia/use-carteira";
import { Btn, Card, fmtBRL, Pill } from "@/components/estrategia/ui";
import { AjudaCriterio, ManualBonificacao, type TopicoManual } from "@/components/estrategia/manual-bonificacao";
import { EnviarResultado } from "@/components/estrategia/enviar-resultado";
import type { ResultadoGestor } from "@/lib/estrategia/resultado-gestor";
import { CRITERIA, type Criterion } from "@/lib/estrategia/bonificacao";
import { calendarSP } from "@/lib/estrategia/calc";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

type Avaliacao = { scores: Partial<Record<Criterion, number>>; errors: { leve: number; medio: number; grave: number; gravissimo: number }; disqualified: boolean; accountResults: Record<string, boolean>; awards: string[] };
type Store = Record<string, Record<string, Avaliacao>>;
// Etapa 363: cada mês salvo guarda uma FOTO dos números das contas (store["snap:AAAA-MM"]). Mês com foto mostra a foto;
// só muda quando você clica em "Gerar nova apuração". Mês sem foto mostra os números ao vivo (mês passado sai do backup diário).
type Row = { id: string; name: string; responsible: string | null; priority: string | null; cpaTarget: number | null; monthly: number | null; spend: number | null; results: number | null };
// mesInteiro: mês fechado lido inteiro da Meta. Foto de mês fechado sem isso foi tirada do backup de 40 dias e pode ter só um pedaço do mês.
type Snap = { at: string; rows: Row[]; mesInteiro?: boolean };
type Total = { spend: number; results: number };
type MesFechado = { mes: string; totais: Record<string, Total>; faltam: number; erro: string | null };
const snapKey = (m: string) => `snap:${m}`;
const getSnap = (s: Store, m: string) => (s as unknown as Record<string, Snap | undefined>)[snapKey(m)] ?? null;
const prevMonthOf = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
const monthLabel = (m: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(`${m}-15T12:00:00`));
function liveRow(l: Linha, m: string, current: string, fechado: Record<string, Total> | null): Row {
  const t = m === current ? l.nums?.month : fechado?.[normId(l.id)];
  return { id: l.id, name: l.name, responsible: l.responsible ?? null, priority: l.priority ?? null, cpaTarget: l.cpaTarget ?? null, monthly: l.monthly ?? null, spend: t?.spend ?? null, results: t?.results ?? null };
}
// Mês fechado: a Meta responde o mês inteiro de cada conta, em lotes (fica guardado no servidor por 6 horas).
async function buscarMes(mes: string, ids: string[], force: boolean): Promise<MesFechado> {
  const out: MesFechado = { mes, totais: {}, faltam: 0, erro: null };
  for (let i = 0; i < ids.length; i += 12) {
    const lote = ids.slice(i, i + 12);
    try {
      const d = await fetch("/api/estrategia/performance/mes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mes, accountIds: lote, force }) }).then((x) => x.json());
      if (d.error) throw new Error(d.error);
      Object.assign(out.totais, d.totais);
      out.faltam += (d.failed ?? []).length;
      if (d.erro) out.erro = d.erro;
    } catch (e) {
      out.faltam += lote.length;
      out.erro = (e as Error).message;
    }
  }
  return out;
}
const emptyEval = (): Avaliacao => ({ scores: {}, errors: { leve: 0, medio: 0, grave: 0, gravissimo: 0 }, disqualified: false, accountResults: {}, awards: [] });
const norm = (n: string | null) => n?.trim() || "Sem gestor";
// Link do Gerenciador no mesmo mês da apuração (o mês atual vai até hoje).
const periodoDoMes = (m: string, current: string) => {
  if (m === current) return "this_month";
  const [y, mo] = m.split("-").map(Number);
  return { since: `${m}-01`, until: `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}` };
};
const percent = (n: number) => `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n)}%`;
function scoreCarteira(perf: number): number {
  if (perf > 80) return 40;
  if (perf >= 70) return 30;
  if (perf >= 50) return 15;
  return 0;
}
const isInauguration = (l: Row) => l.priority === "inauguracao";
const actualCpa = (l: Row) => l.results ? (l.spend ?? 0) / l.results : l.spend ? Infinity : null;
function accountOnTarget(l: Row) {
  const cpa = actualCpa(l);
  const spend = l.spend;
  if (cpa == null || spend == null || l.cpaTarget == null || l.monthly == null) return false;
  return cpa < l.cpaTarget + 1.5 && Math.abs(spend - l.monthly) < 100;
}
export function PerformancePage() {
  const { linhas, loading, error, at, reload } = useCarteira();
  const current = calendarSP().monthStart.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [store, setStore] = useState<Store>({});
  const [saved, setSaved] = useState(false);
  const [prefsOk, setPrefsOk] = useState(false); // só decide ler a Meta depois de saber se o mês já tem foto
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedManager, setSelectedManager] = useState("Todos");
  const [summaryText, setSummaryText] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [envio, setEnvio] = useState<Array<{ r: ResultadoGestor; completo: boolean }> | null>(null);
  const [manual, setManual] = useState<{ topico: TopicoManual; gestor?: string } | null>(null);

  useEffect(() => {
    fetch("/api/estrategia/performance", { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (d.error) throw new Error(d.error);
      const v = d.value && typeof d.value === "object" ? d.value as Store : {};
      setStore(v);
      setPrefsOk(true);
      // mês novo ainda sem avaliação → abre no mês anterior salvo
      const prev = prevMonthOf(current);
      if (!v[current] && !getSnap(v, current) && (v[prev] || getSnap(v, prev))) setMonth(prev);
    }).catch((e: Error) => setLoadError(e.message));
  }, []);

  const snap = getSnap(store, month);
  const [fechado, setFechado] = useState<MesFechado | null>(null);
  const [lendoMes, setLendoMes] = useState(false);
  const doMes = fechado?.mes === month ? fechado : null;
  const liveRows = useMemo(() => (linhas ?? []).map((l) => liveRow(l, month, current, doMes?.totais ?? null)), [linhas, month, current, doMes]);
  const ids = useMemo(() => (linhas ?? []).map((l) => normId(l.id)).sort().join(","), [linhas]);
  // Mês fechado sem foto: lê o mês inteiro na Meta assim que a lista de contas chega.
  const precisaLer = prefsOk && month !== current && !snap && !!ids && !doMes;
  useEffect(() => {
    if (!precisaLer) return;
    let vivo = true;
    void buscarMes(month, ids.split(","), false).then((d) => vivo && setFechado(d));
    return () => { vivo = false; };
  }, [precisaLer, month, ids]);
  const rows = snap ? snap.rows : liveRows;
  const monthOptions = useMemo(() => {
    const set = new Set<string>([current, prevMonthOf(current)]);
    for (const k of Object.keys(store)) { const m = k.replace(/^snap:/, ""); if (/^\d{4}-\d{2}$/.test(m)) set.add(m); }
    return [...set].sort().reverse();
  }, [store, current]);
  const parcial = !!snap && month !== current && !snap.mesInteiro; // foto antiga, com só um pedaço do mês

  const managers = useMemo(() => {
    const grouped = new Map<string, Row[]>();
    for (const l of rows) {
      if (isInauguration(l)) continue;
      const name = norm(l.responsible);
      grouped.set(name, [...(grouped.get(name) ?? []), l]);
    }
    return [...grouped].map(([name, accounts]) => {
      const eligible = accounts.filter((l) => l.cpaTarget != null && l.monthly != null && l.spend != null);
      const accountResults = store[month]?.[name]?.accountResults ?? {};
      const achieved = eligible.filter((l) => accountResults[l.id] ?? accountOnTarget(l)).length;
      const perf = eligible.length ? achieved / eligible.length * 100 : 0;
      const base = store[month]?.[name] ?? emptyEval();
      const scores = { ...base.scores, carteira: scoreCarteira(perf) };
      const penalties = base.errors.leve + base.errors.medio * 3 + base.errors.grave * 8;
      const points = CRITERIA.reduce((sum, c) => sum + (scores[c.id] ?? 0), 0) - penalties;
      const complete = CRITERIA.every((c) => scores[c.id] != null);
      return { name, accounts, eligible, achieved, perf, value: { ...base, accountResults, scores }, penalties, points, complete };
    }).sort((a, b) => Number(b.complete && !b.value.disqualified) - Number(a.complete && !a.value.disqualified) || b.points - a.points || a.name.localeCompare(b.name, "pt-BR"));
  }, [rows, month, store]);
  const ranked = managers.filter((m) => m.complete && !m.value.disqualified);
  const visibleManagers = selectedManager === "Todos" ? managers : managers.filter((m) => m.name === selectedManager);
  const visibleAccounts = rows.filter((l) => !isInauguration(l) && (selectedManager === "Todos" || norm(l.responsible) === selectedManager));

  function buildSummary() {
    const list = visibleManagers;
    const summary = list.map((m) => {
      const missed = m.eligible.length - m.achieved;
      const lines = [m.name.toLocaleUpperCase("pt-BR"), `Bateram a meta: ${m.achieved} de ${m.eligible.length}`, `Não bateram: ${missed} de ${m.eligible.length}`, `${percent(m.perf)} das contas bateram as duas metas = ${m.value.scores.carteira ?? "nota não selecionada"} pontos`];
      for (const c of CRITERIA.slice(1)) lines.push(`${c.title} = ${m.value.scores[c.id] ?? 0} pontos`);
      const errorParts = [
        m.value.errors.leve ? `${m.value.errors.leve} erro(s) leve(s) (−${m.value.errors.leve})` : "",
        m.value.errors.medio ? `${m.value.errors.medio} erro(s) médio(s) (−${m.value.errors.medio * 3})` : "",
        m.value.errors.grave ? `${m.value.errors.grave} erro(s) grave(s) (−${m.value.errors.grave * 8})` : "",
      ].filter(Boolean);
      lines.push(`TOTAL: ${m.points} pontos${errorParts.length ? `, ${errorParts.join(", ")}` : ", sem erros"}${m.value.disqualified ? " · DESCLASSIFICADO" : ""}`);
      return lines.join("\n");
    });
    setSummaryText(summary.join("\n\n"));
    setCopied(false);
    setSummaryOpen(true);
  }

  async function copySummary() {
    try { await navigator.clipboard.writeText(summaryText); setCopied(true); }
    catch { setLoadError("Não foi possível copiar. Selecione e copie o resumo manualmente."); }
  }

  function update(name: string, patch: Partial<Avaliacao>) {
    setSaved(false);
    setStore((s) => {
      const current = s[month]?.[name] ?? emptyEval();
      return { ...s, [month]: { ...s[month], [name]: { ...current, ...patch } } };
    });
  }
  function setAccountResult(manager: string, accountId: string, value: string) {
    const accountResults = { ...store[month]?.[manager]?.accountResults };
    if (value === "auto") delete accountResults[accountId];
    else accountResults[accountId] = value === "atingida";
    update(manager, { accountResults });
  }
  // tira uma foto nova dos números de agora (precisa salvar depois)
  async function novaApuracao() {
    setLoadError(null);
    let rows = liveRows;
    if (month !== current) {
      setLendoMes(true);
      const d = await buscarMes(month, ids.split(",").filter(Boolean), true);
      setLendoMes(false);
      setFechado(d);
      if (d.faltam) { setLoadError(`A apuração não foi trocada: a Meta não respondeu ${d.faltam} conta(s). ${d.erro ?? ""}`); return; }
      rows = (linhas ?? []).map((l) => liveRow(l, month, current, d.totais));
    }
    setSaved(false);
    setStore((s) => ({ ...s, [snapKey(month)]: { at: new Date().toISOString(), rows, mesInteiro: month !== current } } as unknown as Store));
  }
  // Resultado do mês no WhatsApp de cada gestor: salva a avaliação (congela os números) e abre a conferência.
  async function abrirEnvio() {
    if (parcial) { setLoadError('Esta apuração pode ter só um pedaço do mês. Clique em "Gerar nova apuração" antes de enviar pros gestores.'); return; }
    if (!snap && month !== current && (!doMes || doMes.faltam)) { setLoadError("Ainda faltam contas pra ler na Meta. Gere a apuração de novo antes de enviar."); return; }
    if (!(await save())) return;
    const parcialAte = month === current ? calendarSP().today : null;
    setEnvio(visibleManagers.filter((m) => m.name !== "Sem gestor" && m.eligible.length).map((m) => ({
      completo: m.complete,
      r: {
        gestor: m.name, mes: month, parcialAte, bateram: m.achieved, total: m.eligible.length, percentual: m.perf, erros: m.value.errors, desclassificado: m.value.disqualified, pontos: m.points,
        criterios: CRITERIA.map((c) => ({ titulo: c.title, max: c.weight, pontos: m.value.scores[c.id] ?? null, nivel: c.options.find((o) => o.points === m.value.scores[c.id])?.label ?? null })),
        contas: m.eligible.map((l) => {
          const cpa = actualCpa(l), gasto = l.spend ?? 0, cpaIdeal = l.cpaTarget ?? 0, verba = l.monthly ?? 0;
          const manual = m.value.accountResults[l.id];
          return { nome: l.name, cpa: cpa === Infinity ? null : cpa, cpaIdeal, gasto, verba, okCpa: cpa != null && cpa < cpaIdeal + 1.5, okInvest: Math.abs(gasto - verba) < 100, bateu: manual ?? accountOnTarget(l), manual: manual != null && manual !== accountOnTarget(l) };
        }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
      },
    })));
  }
  async function save(): Promise<boolean> {
    setSaving(true); setLoadError(null);
    // Mês fechado só congela com todas as contas lidas; até lá salva as notas, sem a foto.
    const podeCongelar = month === current ? liveRows.length > 0 : !!doMes && !doMes.faltam;
    try {
      // primeira vez salvando o mês → congela os números junto
      const value = snap || !podeCongelar ? store : ({ ...store, [snapKey(month)]: { at: new Date().toISOString(), rows: liveRows, mesInteiro: month !== current } } as unknown as Store);
      if (!snap && podeCongelar) setStore(value);
      const response = await fetch("/api/estrategia/performance", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value }) });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error ?? "Não foi possível salvar.");
      setSaved(true);
      return true;
    } catch (e) { setLoadError((e as Error).message); return false; }
    finally { setSaving(false); }
  }

  return <>
    <PageHeader title="Análise de performance" sub={`Apuração mensal · ${monthLabel(month)}`} noFilter>
      <select aria-label="Mês da apuração" value={month} onChange={(e) => { setMonth(e.target.value); setSaved(false); }} className="h-8 rounded-lg border border-zinc-300 bg-white px-2 text-sm capitalize dark:border-white/10 dark:bg-[#14223F]">
        {monthOptions.map((m) => <option key={m} value={m}>{monthLabel(m)}{getSnap(store, m) ? " · salva" : ""}</option>)}
      </select>
      {snap || month !== current ? <Btn onClick={() => void novaApuracao()} disabled={loading || !linhas || lendoMes || precisaLer}>{lendoMes || precisaLer ? "Lendo o mês na Meta…" : "Gerar nova apuração"}</Btn> : <Btn onClick={() => void reload(true)} disabled={loading}>↻ Atualizar carteira</Btn>}
      <Btn onClick={() => setManual({ topico: "carteira" })}>Manual de bonificação</Btn>
      <Btn onClick={buildSummary}>Gerar resumo</Btn>
      <Btn onClick={() => void abrirEnvio()} disabled={saving || lendoMes || precisaLer || !managers.length}>Enviar pros gestores</Btn>
      <Btn onClick={() => void save()} primary disabled={saving}>{saving ? "Salvando…" : saved ? "Salvo ✓" : "Salvar avaliação"}</Btn>
    </PageHeader>
    <div className="space-y-5 p-4 lg:p-6">
      {loadError ? <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{loadError}</p> : null}
      <Card className="p-4">
        <h2 className="font-semibold">Performance automática por conta</h2>
        <p className="mt-1 text-xs text-zinc-500">A conta só bate a meta quando cumpre as duas condições: CPA menos de R$ 1,50 acima do alvo e investimento a menos de R$ 100 da meta mensal. Deixe o resultado em Automático; ajuste manualmente somente se precisar corrigir a apuração.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Selecionar gestor">
          {["Todos", ...managers.map((m) => m.name)].map((name) => <button key={name} role="tab" aria-selected={selectedManager === name} onClick={() => setSelectedManager(name)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${selectedManager === name ? "bg-blue-600 text-white" : "border border-zinc-300 text-zinc-600 dark:border-white/10 dark:text-zinc-300"}`}>{name}{name !== "Todos" ? ` · ${managers.find((m) => m.name === name)?.eligible.length ?? 0}` : ""}</button>)}
        </div>
        <p className={`mt-3 rounded-lg px-3 py-2 text-xs ${snap && !parcial ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"}`}>
          {parcial && snap
            ? `Esta apuração, de ${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(snap.at))}, pode ter só um pedaço do mês. Clique em "Gerar nova apuração" pra ler o mês inteiro na Meta e depois em "Salvar avaliação".`
            : snap
            ? `Apuração salva em ${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(snap.at))} — os números ficam congelados. Clique em "Gerar nova apuração" só se quiser refazer com os dados de agora.`
            : precisaLer ? `Lendo ${monthLabel(month)} inteiro na Meta…` : `Números ${month !== current ? "do mês inteiro, direto da Meta (CPA ideal e meta são os de hoje)" : "ao vivo"}. Ao clicar em "Salvar avaliação", os números ficam congelados.`}
          {!snap && doMes?.faltam ? ` Atenção: a Meta não respondeu ${doMes.faltam} conta(s), que ficaram fora do cálculo. Clique em "Gerar nova apuração" daqui a alguns minutos.` : ""}
        </p>
        {loading && !linhas && !snap ? <p className="mt-4 text-sm text-zinc-500">Carregando contas e resultados do mês…</p> : null}
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-xs">
            <thead className="text-zinc-500"><tr>{["Gestor", "Conta", "CPA real / limite", "Investimento / meta", "Resultado"].map((x) => <th key={x} className="border-b border-zinc-200 px-3 py-2 font-medium dark:border-white/10">{x}</th>)}</tr></thead>
            <tbody>{visibleAccounts.map((l) => {
              const cpa = actualCpa(l); const spend = l.spend; const configured = l.cpaTarget != null && l.monthly != null;
              const okCpa = cpa != null && l.cpaTarget != null && cpa < l.cpaTarget + 1.5;
              const okSpend = spend != null && l.monthly != null && Math.abs(spend - l.monthly) < 100;
              const manager = norm(l.responsible);
              const manual = store[month]?.[manager]?.accountResults?.[l.id];
              const hit = manual ?? accountOnTarget(l);
              const shortfall = spend != null && l.monthly != null ? l.monthly - spend : null;
              const yellow = !hit && shortfall != null && shortfall >= 100 && shortfall <= 200;
              const rowClass = yellow ? "bg-amber-50/80 dark:bg-amber-950/25" : "";
              return <tr key={l.id} className={`border-b border-zinc-100 dark:border-white/5 ${rowClass}`}>
                <td className="px-3 py-2">{norm(l.responsible)}</td><td className="px-3 py-2 font-medium"><a href={adsManagerUrl(l.id, periodoDoMes(month, current))} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" aria-label={`Abrir ${l.name} no Gerenciador de Anúncios`} className="text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-300">{l.name} <span aria-hidden="true">↗</span></a></td>
                <td className="px-3 py-2">{cpa === Infinity ? "Sem conversões" : fmtBRL(cpa)} <span className="text-zinc-400">/ &lt; {fmtBRL(l.cpaTarget == null ? null : l.cpaTarget + 1.5)}</span></td>
                <td className="px-3 py-2">{fmtBRL(spend)} <span className="text-zinc-400">/ {fmtBRL(l.monthly)}</span></td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">{!configured ? <Pill tone="off">Configure CPA e meta</Pill> : hit ? <Pill tone="ok">Meta atingida{manual != null ? " · manual" : ""}</Pill> : yellow ? <Pill tone="warn">Investimento R$ 100–200 abaixo{!okCpa && cpa != null ? " · CPA também fora" : ""}</Pill> : <Pill tone="bad">Fora da meta{cpa != null && !okCpa ? " · CPA" : ""}{spend != null && !okSpend ? " · investimento" : ""}{manual != null ? " · manual" : ""}</Pill>}
                    <select aria-label={`Resultado manual de ${l.name}`} value={manual == null ? "auto" : manual ? "atingida" : "fora"} onChange={(e) => setAccountResult(manager, l.id, e.target.value)} className="h-7 rounded-md border border-zinc-300 bg-white px-1.5 text-xs dark:border-white/10 dark:bg-[#14223F]">
                      <option value="auto">Automático</option><option value="atingida">Marcar meta atingida</option><option value="fora">Marcar fora da meta</option>
                    </select>
                  </div>
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {at && !snap ? <p className="mt-2 text-xs text-zinc-400">Carteira atualizada às {new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(at)}. O percentual é calculado automaticamente: contas que bateram as duas condições ÷ contas com CPA, meta mensal e dados carregados. Contas em inauguração ficam fora.</p> : null}
      </Card>

      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Ranking geral do mês</h2><p className="mt-1 text-xs text-zinc-500">A pontuação da carteira segue automaticamente o percentual batido. Nos demais tópicos, escolha a nota manualmente.</p></div></div>
        <div className="mt-4 space-y-5">
          {visibleManagers.map((m) => <section key={m.name} className="rounded-lg border border-zinc-200 p-3 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-blue-600/10 text-xs font-bold text-blue-700 dark:text-blue-300">{m.complete && !m.value.disqualified ? ranked.indexOf(m) + 1 : "·"}</span><h3 className="font-semibold">{m.name}</h3></div><div className="flex items-center gap-2"><span className="text-xs text-zinc-500">{m.points} pts {m.value.disqualified ? "· desclassificado" : !m.complete ? "· avaliação incompleta" : ""}</span><span className="text-xs font-semibold">Carteira {percent(m.perf)} ({m.achieved}/{m.eligible.length})</span></div></div>
            <div className="mb-2 rounded-lg bg-blue-50 p-2 text-xs dark:bg-blue-950/30"><div className="font-medium">Performance da carteira</div><div className="mt-1">Bateram: <b>{m.achieved} de {m.eligible.length}</b> · Não bateram: <b>{m.eligible.length - m.achieved} de {m.eligible.length}</b></div><div className="mt-0.5">Percentual: <b>{percent(m.perf)}</b> · pontuação automática: <b>{m.value.scores.carteira} pts</b></div><div className="mt-0.5 text-zinc-500">40 pontos possíveis</div></div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{CRITERIA.map((c) => c.id === "carteira" ? <div key={c.id} className="text-xs"><span className="mb-1 flex items-center justify-between gap-1 text-zinc-500">Performance da carteira · automático<AjudaCriterio sobre={c.title} onClick={() => setManual({ topico: "carteira", gestor: m.name })} /></span><div className="flex h-9 items-center rounded-lg border border-blue-200 bg-blue-50 px-2 font-semibold text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">{c.options.find((o) => o.points === m.value.scores.carteira)?.label} · {m.value.scores.carteira} pts</div></div> : <div key={c.id} className="text-xs"><span className="mb-1 flex items-center justify-between gap-1 text-zinc-500">{c.title} · {c.weight} pts<AjudaCriterio sobre={c.title} onClick={() => setManual({ topico: c.id, gestor: m.name })} /></span><select aria-label={`${c.title} de ${m.name}`} value={m.value.scores[c.id] ?? ""} onChange={(e) => update(m.name, { scores: { ...m.value.scores, [c.id]: Number(e.target.value) } })} className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 dark:border-white/10 dark:bg-[#14223F]"><option value="" disabled>Selecione</option>{c.options.map((o) => <option key={o.points} value={o.points}>{o.label} · {o.points} pts</option>)}</select></div>)}</div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {[{ id: "leve", label: "Erros leves · −1" }, { id: "medio", label: "Erros médios · −3" }, { id: "grave", label: "Erros graves · −8" }].map((x) => <div key={x.id} className="text-xs text-zinc-500"><span className="mb-1 flex items-center justify-between gap-1">{x.label}<AjudaCriterio sobre={x.label} onClick={() => setManual({ topico: "erros", gestor: m.name })} /></span><input type="number" aria-label={`${x.label} de ${m.name}`} min="0" value={m.value.errors[x.id as "leve" | "medio" | "grave"]} onChange={(e) => update(m.name, { errors: { ...m.value.errors, [x.id]: Math.max(0, Number(e.target.value)) } })} className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-zinc-900 dark:border-white/10 dark:bg-[#14223F] dark:text-zinc-100" /></div>)}
              <label className="flex items-center gap-2 self-end rounded-lg border border-red-200 p-2 text-xs dark:border-red-900"><input type="checkbox" checked={m.value.disqualified} onChange={(e) => update(m.name, { disqualified: e.target.checked })} />Erro gravíssimo · desclassificar</label>
            </div>
          </section>)}
          {!managers.length && !loading ? <p className="text-sm text-zinc-500">Nenhuma conta ativa e exibida na carteira.</p> : null}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-zinc-200 p-4 dark:border-white/10"><h2 className="font-semibold">Classificação do mês</h2><p className="mt-1 text-xs text-zinc-500">Pontuação final = soma dos cinco critérios menos os erros.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead className="text-xs text-zinc-500"><tr>{["Posição", "Gestor", "Pontuação"].map((x) => <th key={x} className="px-4 py-3 font-medium">{x}</th>)}</tr></thead><tbody>{managers.map((m) => { const i = ranked.indexOf(m); return <tr key={m.name} className="border-t border-zinc-100 dark:border-white/5"><td className="px-4 py-3">{m.value.disqualified ? "Desclassificado" : !m.complete ? "Incompleto" : i >= 0 && i < 3 ? `Top ${i + 1}` : "—"}</td><td className="px-4 py-3 font-medium">{m.name}</td><td className="px-4 py-3">{m.points} pts</td></tr>; })}</tbody></table></div>
      </Card>
      {saved ? <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">Avaliação de {month} salva.</p> : null}
      {envio ? <EnviarResultado itens={envio} titulo={monthLabel(month)} onClose={() => setEnvio(null)} /> : null}
      {manual ? (
        <ManualBonificacao
          topico={manual.topico}
          gestor={manual.gestor}
          notas={managers.find((m) => m.name === manual.gestor)?.value.scores}
          onTopico={(topico) => setManual((x) => (x ? { ...x, topico } : x))}
          onNota={(c, pontos) => manual.gestor && update(manual.gestor, { scores: { ...managers.find((m) => m.name === manual.gestor)?.value.scores, [c]: pontos } })}
          onClose={() => setManual(null)}
        />
      ) : null}
      {summaryOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Resumo da análise"><Card className="w-full max-w-xl p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">Resumo para compartilhar</h2><button onClick={() => setSummaryOpen(false)} aria-label="Fechar" className="rounded px-2 py-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10">✕</button></div><textarea readOnly value={summaryText} className="mt-3 h-72 w-full resize-y rounded-lg border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs leading-relaxed dark:border-white/10 dark:bg-[#070F1F]"/><div className="mt-3 flex justify-end gap-2"><Btn onClick={() => setSummaryOpen(false)}>Fechar</Btn><Btn primary onClick={() => void copySummary()}>{copied ? "Copiado ✓" : "Copiar resumo"}</Btn></div></Card></div> : null}
    </div>
  </>;
}
