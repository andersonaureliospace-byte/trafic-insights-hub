"use client";

import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/estrategia/shell";
import { useCarteira, type Linha } from "@/components/estrategia/use-carteira";
import { Btn, Card, fmtBRL, Pill } from "@/components/estrategia/ui";
import { calendarSP } from "@/lib/estrategia/calc";

type Criterion = "carteira" | "operacional" | "evolucao" | "criticas" | "proatividade";
type Avaliacao = { scores: Partial<Record<Criterion, number>>; errors: { leve: number; medio: number; grave: number; gravissimo: number }; disqualified: boolean; awards: string[] };
type Store = Record<string, Record<string, Avaliacao>>;
type Option = { label: string; points: number };
const CRITERIA: Array<{ id: Criterion; title: string; weight: number; options: Option[] }> = [
  { id: "carteira", title: "Performance da carteira", weight: 40, options: [{ label: "Acima de 80%", points: 40 }, { label: "Entre 70% e 79%", points: 30 }, { label: "Entre 50% e 69%", points: 15 }, { label: "Abaixo de 50%", points: 0 }] },
  { id: "operacional", title: "Excelência operacional", weight: 20, options: [{ label: "Excelente", points: 20 }, { label: "Boa", points: 15 }, { label: "Regular", points: 10 }, { label: "Baixa", points: 5 }, { label: "Insatisfatória", points: 0 }] },
  { id: "evolucao", title: "Evolução das contas", weight: 15, options: [{ label: "Excelente", points: 15 }, { label: "Boa", points: 10 }, { label: "Parcial", points: 5 }, { label: "Sem evolução", points: 0 }] },
  { id: "criticas", title: "Gestão das contas críticas", weight: 15, options: [{ label: "Excelente", points: 15 }, { label: "Boa", points: 10 }, { label: "Regular", points: 5 }, { label: "Sem evolução", points: 0 }] },
  { id: "proatividade", title: "Proatividade", weight: 10, options: [{ label: "Excelente", points: 10 }, { label: "Boa", points: 7 }, { label: "Regular", points: 4 }, { label: "Baixa", points: 0 }] },
];
const AWARDS = ["Espírito Speed", "Excelência Operacional", "Proatividade do Mês"];
const emptyEval = (): Avaliacao => ({ scores: {}, errors: { leve: 0, medio: 0, grave: 0, gravissimo: 0 }, disqualified: false, awards: [] });
const norm = (n: string | null) => n?.trim() || "Sem gestor";
const percent = (n: number) => `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n)}%`;
const actualCpa = (l: Linha) => l.nums?.month.results ? l.nums.month.spend / l.nums.month.results : l.nums?.month.spend ? Infinity : null;
function accountOnTarget(l: Linha) {
  const cpa = actualCpa(l);
  const spend = l.nums?.month.spend;
  if (cpa == null || spend == null || l.cpaTarget == null || l.monthly == null) return false;
  return cpa < l.cpaTarget + 1.5 && Math.abs(spend - l.monthly) < 100;
}
function seedScore(perf: number): number {
  return perf > 80 ? 40 : perf >= 70 ? 30 : perf >= 50 ? 15 : 0;
}

export function PerformancePage() {
  const { linhas, loading, error, at, reload } = useCarteira();
  const month = calendarSP().monthStart.slice(0, 7);
  const [store, setStore] = useState<Store>({});
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/estrategia/performance", { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (d.error) throw new Error(d.error);
      setStore(d.value && typeof d.value === "object" ? d.value as Store : {});
    }).catch((e: Error) => setLoadError(e.message));
  }, []);

  const managers = useMemo(() => {
    const grouped = new Map<string, Linha[]>();
    for (const l of linhas ?? []) {
      const name = norm(l.responsible);
      grouped.set(name, [...(grouped.get(name) ?? []), l]);
    }
    return [...grouped].map(([name, accounts]) => {
      const eligible = accounts.filter((l) => l.cpaTarget != null && l.monthly != null);
      const achieved = eligible.filter(accountOnTarget).length;
      const perf = eligible.length ? achieved / eligible.length * 100 : 0;
      const base = store[month]?.[name] ?? emptyEval();
      const scores = { ...base.scores };
      if (scores.carteira == null) scores.carteira = seedScore(perf);
      const penalties = base.errors.leve + base.errors.medio * 3 + base.errors.grave * 8;
      const points = CRITERIA.reduce((sum, c) => sum + (scores[c.id] ?? 0), 0) - penalties;
      const complete = CRITERIA.every((c) => scores[c.id] != null);
      return { name, accounts, eligible, achieved, perf, value: { ...base, scores }, penalties, points, complete, payout: base.disqualified ? 0 : base.awards.length * 150 };
    }).sort((a, b) => Number(b.complete && !b.value.disqualified) - Number(a.complete && !a.value.disqualified) || b.points - a.points || a.name.localeCompare(b.name, "pt-BR"));
  }, [linhas, month, store]);
  const ranked = managers.filter((m) => m.complete && !m.value.disqualified);

  function update(name: string, patch: Partial<Avaliacao>) {
    setSaved(false);
    setStore((s) => {
      const current = s[month]?.[name] ?? emptyEval();
      return { ...s, [month]: { ...s[month], [name]: { ...current, ...patch } } };
    });
  }
  async function save() {
    setSaving(true); setLoadError(null);
    try {
      const response = await fetch("/api/estrategia/performance", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: store }) });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error ?? "Não foi possível salvar.");
      setSaved(true);
    } catch (e) { setLoadError((e as Error).message); }
    finally { setSaving(false); }
  }

  return <>
    <PageHeader title="Análise de performance" sub={`Apuração mensal · ${new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(`${month}-15T12:00:00`))}`} noFilter>
      <Btn onClick={() => void reload(true)} disabled={loading}>↻ Atualizar carteira</Btn>
      <Btn onClick={() => void save()} primary disabled={saving}>{saving ? "Salvando…" : saved ? "Salvo ✓" : "Salvar avaliação"}</Btn>
    </PageHeader>
    <div className="space-y-5 p-4 lg:p-6">
      <Card className="p-4">
        <h2 className="font-semibold">Performance automática por conta</h2>
        <p className="mt-1 text-xs text-zinc-500">A conta só bate a meta quando cumpre as duas condições: CPA até R$ 1,50 acima do alvo e investimento dentro de ±R$ 100 da meta mensal.</p>
        {loading && !linhas ? <p className="mt-4 text-sm text-zinc-500">Carregando contas e resultados do mês…</p> : null}
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-xs">
            <thead className="text-zinc-500"><tr>{["Gestor", "Conta", "CPA real / limite", "Investimento / meta", "Resultado"].map((x) => <th key={x} className="border-b border-zinc-200 px-3 py-2 font-medium dark:border-white/10">{x}</th>)}</tr></thead>
            <tbody>{(linhas ?? []).map((l) => {
              const cpa = actualCpa(l); const spend = l.nums?.month.spend ?? null; const configured = l.cpaTarget != null && l.monthly != null;
              const okCpa = cpa != null && l.cpaTarget != null && cpa < l.cpaTarget + 1.5;
              const okSpend = spend != null && l.monthly != null && Math.abs(spend - l.monthly) < 100;
              return <tr key={l.id} className="border-b border-zinc-100 dark:border-white/5">
                <td className="px-3 py-2">{norm(l.responsible)}</td><td className="px-3 py-2 font-medium">{l.name}</td>
                <td className="px-3 py-2">{cpa === Infinity ? "Sem conversões" : fmtBRL(cpa)} <span className="text-zinc-400">/ &lt; {fmtBRL(l.cpaTarget == null ? null : l.cpaTarget + 1.5)}</span></td>
                <td className="px-3 py-2">{fmtBRL(spend)} <span className="text-zinc-400">/ {fmtBRL(l.monthly)}</span></td>
                <td className="px-3 py-2">{!configured ? <Pill tone="off">Configure CPA e meta</Pill> : accountOnTarget(l) ? <Pill tone="ok">Meta atingida</Pill> : <Pill tone="bad">Fora da meta{cpa != null && !okCpa ? " · CPA" : ""}{spend != null && !okSpend ? " · investimento" : ""}</Pill>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {at ? <p className="mt-2 text-[11px] text-zinc-400">Carteira atualizada às {new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(at)}. Contas sem CPA ou meta mensal ficam fora do percentual.</p> : null}
      </Card>

      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Ranking geral do mês</h2><p className="mt-1 text-xs text-zinc-500">Selecione a avaliação de cada tópico. A nota da carteira vem sugerida pela apuração automática e pode ser ajustada.</p></div><p className="text-xs text-zinc-500">Top 1 R$ 700 · Top 2 R$ 500 · Top 3 R$ 400</p></div>
        <div className="mt-4 space-y-5">
          {managers.map((m, i) => <section key={m.name} className="rounded-lg border border-zinc-200 p-3 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-blue-600/10 text-xs font-bold text-blue-700 dark:text-blue-300">{m.complete && !m.value.disqualified ? ranked.indexOf(m) + 1 : "·"}</span><h3 className="font-semibold">{m.name}</h3></div><div className="flex items-center gap-2"><span className="text-xs text-zinc-500">{m.points} pts {m.value.disqualified ? "· desclassificado" : !m.complete ? "· avaliação incompleta" : ""}</span><span className="text-xs font-semibold">Carteira {percent(m.perf)} ({m.achieved}/{m.eligible.length})</span></div></div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{CRITERIA.map((c) => <label key={c.id} className="text-xs"><span className="mb-1 block text-zinc-500">{c.title} · {c.weight} pts {c.id === "carteira" ? `(${percent(m.perf)} sugerido)` : ""}</span><select value={m.value.scores[c.id] ?? ""} onChange={(e) => update(m.name, { scores: { ...m.value.scores, [c.id]: Number(e.target.value) } })} className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 dark:border-white/10 dark:bg-[#141924]"><option value="" disabled>Selecione</option>{c.options.map((o) => <option key={o.points} value={o.points}>{o.label} · {o.points} pts</option>)}</select></label>)}</div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {[{ id: "leve", label: "Erros leves · −1" }, { id: "medio", label: "Erros médios · −3" }, { id: "grave", label: "Erros graves · −8" }].map((x) => <label key={x.id} className="text-xs text-zinc-500">{x.label}<input type="number" min="0" value={m.value.errors[x.id as "leve" | "medio" | "grave"]} onChange={(e) => update(m.name, { errors: { ...m.value.errors, [x.id]: Math.max(0, Number(e.target.value)) } })} className="mt-1 h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-zinc-900 dark:border-white/10 dark:bg-[#141924] dark:text-zinc-100" /></label>)}
              <label className="flex items-center gap-2 self-end rounded-lg border border-red-200 p-2 text-xs dark:border-red-900"><input type="checkbox" checked={m.value.disqualified} onChange={(e) => update(m.name, { disqualified: e.target.checked })} />Erro gravíssimo · desclassificar</label>
              <div className="text-xs text-zinc-500">Categorias especiais<select multiple value={m.value.awards} onChange={(e) => update(m.name, { awards: Array.from(e.target.selectedOptions, (o) => o.value) })} className="mt-1 h-[72px] w-full rounded-lg border border-zinc-300 bg-white px-2 dark:border-white/10 dark:bg-[#141924]">{AWARDS.map((a) => <option key={a} value={a}>{a} · R$ 150</option>)}</select></div>
            </div>
          </section>)}
          {!managers.length && !loading ? <p className="text-sm text-zinc-500">Nenhuma conta ativa e exibida na carteira.</p> : null}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-zinc-200 p-4 dark:border-white/10"><h2 className="font-semibold">Resultado da bonificação</h2><p className="mt-1 text-xs text-zinc-500">Pontuação final = soma dos cinco critérios menos os erros. As premiações especiais são somadas ao valor do Top 3.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="text-xs text-zinc-500"><tr>{["Posição", "Gestor", "Pontuação", "Premiações", "Total"].map((x) => <th key={x} className="px-4 py-3 font-medium">{x}</th>)}</tr></thead><tbody>{managers.map((m) => { const i = ranked.indexOf(m); const place = i >= 0 ? [700, 500, 400][i] ?? 0 : 0; const total = place + m.payout; return <tr key={m.name} className="border-t border-zinc-100 dark:border-white/5"><td className="px-4 py-3">{m.value.disqualified ? "Desclassificado" : !m.complete ? "Incompleto" : i >= 0 && i < 3 ? `Top ${i + 1}` : "—"}</td><td className="px-4 py-3 font-medium">{m.name}</td><td className="px-4 py-3">{m.points} pts</td><td className="px-4 py-3">{m.value.awards.join(", ") || "—"}</td><td className="px-4 py-3 font-semibold">{fmtBRL(total)}</td></tr>; })}</tbody></table></div>
      </Card>
      {loadError ? <p className="text-sm text-red-600">{loadError}</p> : null}
      {saved ? <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">Avaliação de {month} salva.</p> : null}
    </div>
  </>;
}
