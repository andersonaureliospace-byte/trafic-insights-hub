"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Btn, Card, fmtBRL, fmtInt, Pill } from "@/components/estrategia/ui";
import { loadClientes, type Cliente } from "@/components/estrategia/use-carteira";
import { PainelTokens } from "@/components/estrategia/conversao-tokens";
import { todayBrt } from "@/lib/meta/daily-range";
import { ehSocial, mesesDaTela, resumir, type LojaConectada, type MesLoja, type Resumo } from "@/lib/ssotica/shared";

// Aba Conversão: faturamento total e de rede social (ssOtica) x conversas e investimento (Meta), por loja e por mês.
// Abre com o que está guardado; só consulta o ssOtica e a Meta no "Atualizar" e na rotina da madrugada.

type Dados = { lojas: LojaConectada[]; meses: MesLoja[]; marcadas: Record<string, boolean> };
type Col = "faturamento" | "fatSocial" | "investimento" | "leads" | "vendasSocial" | "conversao" | "retorno";

const COLS: Array<{ id: Col; label: string; title?: string }> = [
  { id: "faturamento", label: "Faturamento" },
  { id: "fatSocial", label: "Rede social" },
  { id: "investimento", label: "Investimento" },
  { id: "leads", label: "Conversas" },
  { id: "vendasSocial", label: "Vendas rede social" },
  { id: "conversao", label: "Conversão", title: "Vendas de rede social ÷ conversas do Meta" },
  { id: "retorno", label: "Retorno", title: "Faturamento de rede social ÷ investimento" },
];

const pct = (v: number | null) => (v == null ? "—" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v * 100)}%`);
const vezes = (v: number | null) => (v == null ? "—" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v)}x`);
const reais = (v: number | null) => (v == null ? "—" : `R$ ${fmtInt(v)}`);
const mesNome = (m: string) => {
  const s = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${m}-15T12:00:00Z`));
  return s[0].toUpperCase() + s.slice(1);
};
const valor = (r: Resumo, c: Col) =>
  c === "conversao" ? pct(r.conversao) : c === "retorno" ? vezes(r.retorno) : c === "leads" || c === "vendasSocial" ? (r[c] == null ? "—" : fmtInt(r[c]!)) : reais(r[c]);

function Kpi({ label, v, sub }: { label: string; v: string; sub: string }) {
  return (
    <Card className="p-4">
      <div className="text-sm text-zinc-500">{label}</div>
      <div className="mt-1 font-display text-2xl font-extrabold tracking-tight tabular-nums">{v}</div>
      <div className="mt-0.5 text-sm text-zinc-500">{sub}</div>
    </Card>
  );
}

export function ConversaoPage() {
  const { ui } = useEstr();
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [painel, setPainel] = useState(false);
  const [periodo, setPeriodo] = useState("3m");
  const [contaSelecionada, setContaSelecionada] = useState("todas");
  const [ord, setOrd] = useState<{ col: Col; desc: boolean }>({ col: "faturamento", desc: true });
  const [aberta, setAberta] = useState<string | null>(null);
  const [fila, setFila] = useState<{ feito: number; total: number; nome: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cal = useMemo(() => mesesDaTela(todayBrt()), []);
  const todosMeses = useMemo(() => [...(cal.atual ? [cal.atual] : []), ...cal.fechados], [cal]);

  const buscar = useCallback(async () => {
    const d = await fetch("/api/estrategia/conversao", { cache: "no-store" }).then((r) => r.json());
    if (d.error) throw new Error(d.error);
    setDados(d as Dados);
    return d as Dados;
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o estado só muda depois da resposta do servidor
    Promise.all([buscar(), loadClientes().then((c) => setClientes(c.filter((x) => x.active && !x.archived)))]).catch((e: Error) => setErro(e.message));
  }, [buscar]);

  const visiveis = useMemo(
    () => clientes.filter((c) => !ui.resp || (ui.resp === "__none" ? !c.responsible : c.responsible === ui.resp)),
    [clientes, ui.resp],
  );

  async function atualizar(contas: string[]) {
    setAviso(null);
    const jobs = contas.flatMap((conta) => todosMeses.map((mes) => ({ conta, mes })));
    const falhas = new Map<string, string>();
    let semMeta = 0;
    for (let i = 0; i < jobs.length; i++) {
      const { conta, mes } = jobs[i];
      if (falhas.has(conta)) continue;
      const nome = clientes.find((c) => c.id === conta)?.name ?? conta;
      setFila({ feito: i, total: jobs.length, nome });
      try {
        const r = await fetch("/api/estrategia/conversao/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conta, mes }),
        }).then((x) => x.json());
        if (r.error) throw new Error(r.error);
        if (r.status === "sem-meta") semMeta++;
      } catch (e) {
        falhas.set(conta, `${nome}: ${(e as Error).message}`);
      }
      if (i % todosMeses.length === todosMeses.length - 1) await buscar().catch(() => {});
    }
    await buscar().catch((e: Error) => setErro(e.message));
    setFila(null);
    const partes = [...falhas.values()];
    if (semMeta) partes.push("A Meta não respondeu em alguns meses: as conversas deles entram na próxima atualização.");
    setAviso(partes.join("\n") || null);
  }

  const marcadas = useMemo(() => dados?.marcadas ?? {}, [dados]);
  const mesesSel = useMemo(() => (periodo === "3m" ? cal.fechados : [periodo]), [periodo, cal]);
  const conectadas = useMemo(() => {
    const s = new Set((dados?.lojas ?? []).map((l) => l.conta));
    return visiveis.filter((c) => s.has(c.id));
  }, [dados, visiveis]);

  const lojasFiltradas = useMemo(
    () => contaSelecionada === "todas" ? conectadas : conectadas.filter((c) => c.id === contaSelecionada),
    [conectadas, contaSelecionada],
  );

  const linhas = useMemo(() => {
    const l = lojasFiltradas.map((c) => {
      const meses = (dados?.meses ?? []).filter((m) => m.conta === c.id);
      return { c, meses, r: resumir(meses.filter((m) => mesesSel.includes(m.mes)), marcadas), erro: dados?.lojas.find((x) => x.conta === c.id)?.erro ?? null };
    });
    // Sem dado fica sempre no fim.
    return l.sort((a, b) => {
      const x = a.r.meses ? a.r[ord.col] : null;
      const y = b.r.meses ? b.r[ord.col] : null;
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return ord.desc ? y - x : x - y;
    });
  }, [lojasFiltradas, dados, mesesSel, marcadas, ord]);

  const doPeriodo = useMemo(() => linhas.flatMap((l) => l.meses.filter((m) => mesesSel.includes(m.mes))), [linhas, mesesSel]);
  const total = useMemo(() => resumir(doPeriodo, marcadas), [doPeriodo, marcadas]);

  const origens = useMemo(() => {
    const m = new Map<string, { n: number; v: number }>();
    for (const l of doPeriodo)
      for (const s of l.origens)
        for (const o of s.o) {
          const x = m.get(o) ?? { n: 0, v: 0 };
          m.set(o, { n: x.n + s.n, v: x.v + s.v });
        }
    return [...m].sort((a, b) => b[1].n - a[1].n);
  }, [doPeriodo]);

  async function alternar(o: string) {
    if (!dados) return;
    const antes = dados.marcadas;
    const prox = { ...antes, [o]: !ehSocial(o, antes) };
    setDados({ ...dados, marcadas: prox });
    try {
      const r = await fetch("/api/estrategia/conversao", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ marcadas: prox }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
    } catch (e) {
      setDados((d) => (d ? { ...d, marcadas: antes } : d));
      setAviso((e as Error).message);
    }
  }

  const th = "px-3 py-2.5 text-right text-xs font-medium whitespace-nowrap text-zinc-500";
  const td = "px-3 py-3 text-right tabular-nums whitespace-nowrap";

  return (
    <div className="flex flex-col">
      <PageHeader title="Conversão" sub="Quanto cada loja faturou e quanto veio da rede social">
        <Btn onClick={() => setPainel(true)} disabled={!dados || !!fila}>Tokens</Btn>
        <Btn primary disabled={!!fila || !lojasFiltradas.length} onClick={() => void atualizar(lojasFiltradas.map((c) => c.id))}>
          {fila ? `Atualizando ${fila.feito + 1} de ${fila.total}` : "Atualizar"}
        </Btn>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 pb-10 lg:px-6">
        {erro ? <Card className="p-4 text-sm text-red-600 dark:text-red-400">{erro}</Card> : null}
        {!dados && !erro ? <p className="py-10 text-center text-sm text-zinc-500">Carregando…</p> : null}
        {fila ? <p role="status" className="text-sm text-zinc-500">Buscando {fila.nome}. Deixe esta aba aberta até terminar.</p> : null}
        {aviso ? <Card className="p-3 text-sm whitespace-pre-line text-amber-700 dark:text-amber-300">{aviso}</Card> : null}

        {dados && !conectadas.length ? (
          <Card className="flex flex-col items-center gap-3 p-10 text-center">
            <div className="font-display text-lg font-bold">Nenhuma loja conectada{ui.resp ? " nesse responsável" : ""}</div>
            <p className="max-w-md text-sm text-zinc-500">Cole os tokens do ssOtica de uma vez. O Hub preenche as lojas, testa cada uma e busca os últimos 3 meses.</p>
            <Btn primary onClick={() => setPainel(true)}>Colar tokens</Btn>
          </Card>
        ) : null}

        {dados && conectadas.length ? (
          <>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Loja
              <select
                value={contaSelecionada}
                onChange={(e) => setContaSelecionada(e.target.value)}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 font-normal dark:border-white/10 dark:bg-zinc-900"
              >
                <option value="todas">Todas as lojas</option>
                {conectadas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Período">
              {[{ id: "3m", label: "Últimos 3 meses" }, ...todosMeses.map((m) => ({ id: m, label: m === cal.atual ? `${mesNome(m)} até ontem` : mesNome(m) }))].map((p) => (
                <button
                  key={p.id}
                  aria-pressed={periodo === p.id}
                  onClick={() => setPeriodo(p.id)}
                  className={`rounded-full border px-3 py-1.5 text-sm font-medium ${periodo === p.id ? "border-blue-600 bg-blue-600 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"}`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi label="Faturamento total" v={reais(total.faturamento)} sub={`${fmtInt(total.vendas)} vendas em ${linhas.filter((l) => l.r.meses).length} lojas`} />
              <Kpi label="Faturamento rede social" v={total.comOrigem ? reais(total.fatSocial) : "—"} sub={total.comOrigem && total.faturamento ? `${pct(total.fatSocial / total.faturamento)} do total` : "Sem origem preenchida"} />
              <Kpi label="Conversão" v={pct(total.conversao)} sub={total.leads == null ? "Sem dados do Meta" : `${fmtInt(total.vendasSocial)} vendas, ${fmtInt(total.leads)} conversas`} />
              <Kpi label="Retorno" v={vezes(total.retorno)} sub={total.investimento == null ? "Sem dados do Meta" : `${reais(total.investimento)} investidos`} />
            </div>

            <Card className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-white/10">
                    <th className={`${th} text-left!`}>Loja</th>
                    {COLS.map((c) => (
                      <th key={c.id} className={th} aria-sort={ord.col === c.id ? (ord.desc ? "descending" : "ascending") : undefined}>
                        <button title={c.title} onClick={() => setOrd((o) => ({ col: c.id, desc: o.col === c.id ? !o.desc : true }))} className={ord.col === c.id ? "text-blue-700 dark:text-blue-300" : "hover:text-zinc-900 dark:hover:text-zinc-100"}>
                          {c.label}{ord.col === c.id ? (ord.desc ? " ↓" : " ↑") : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map(({ c, meses, r, erro: e }) => {
                    const cobertura = r.vendas ? r.comOrigem / r.vendas : null;
                    const on = aberta === c.id;
                    return (
                      <Fragment key={c.id}>
                        <tr className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50 dark:border-white/5 dark:hover:bg-white/[0.03]">
                          <td className="px-3 py-3">
                            <button onClick={() => setAberta(on ? null : c.id)} aria-expanded={on} className="text-left font-medium hover:text-blue-700 dark:hover:text-blue-300">
                              <span className="mr-1.5 inline-block w-3 text-zinc-400">{on ? "▾" : "▸"}</span>{c.name}
                            </button>
                            <div className="mt-1 flex flex-wrap gap-1 pl-[18px] empty:hidden">
                              {e ? <Pill tone="bad" title={e}>Erro ao atualizar</Pill> : null}
                              {r.meses < mesesSel.length ? <Pill tone="off">{r.meses ? `Só ${r.meses} de ${mesesSel.length} meses` : "Sem dados ainda"}</Pill> : null}
                              {cobertura != null && cobertura < 0.7 ? <Pill tone="warn" title="Sem a origem marcada na venda, a rede social aparece menor do que é.">Origem em só {pct(cobertura)} das vendas</Pill> : null}
                            </div>
                          </td>
                          {COLS.map((k) => {
                            const semOrigem = !r.comOrigem && (k.id === "fatSocial" || k.id === "vendasSocial");
                            return (
                              <td key={k.id} className={`${td} ${k.id === "conversao" ? "font-semibold" : ""}`}>
                                {!r.meses || semOrigem ? "—" : valor(r, k.id)}
                                {k.id === "fatSocial" && r.meses && r.comOrigem && r.faturamento ? <div className="text-xs text-zinc-500">{pct(r.fatSocial / r.faturamento)}</div> : null}
                              </td>
                            );
                          })}
                        </tr>
                        {on
                          ? todosMeses.map((m) => {
                              const x = resumir(meses.filter((y) => y.mes === m), marcadas);
                              return (
                                <tr key={m} className="bg-zinc-50 text-zinc-600 dark:bg-white/[0.03] dark:text-zinc-300">
                                  <td className="py-2 pr-3 pl-9">{m === cal.atual ? `${mesNome(m)} até ontem` : mesNome(m)}</td>
                                  {COLS.map((k) => (
                                    <td key={k.id} className={`${td} py-2!`}>
                                      {!x.meses || (!x.comOrigem && (k.id === "fatSocial" || k.id === "vendasSocial")) ? "—" : k.id === "faturamento" || k.id === "fatSocial" ? <span title={fmtBRL(x[k.id])}>{valor(x, k.id)}</span> : valor(x, k.id)}
                                    </td>
                                  ))}
                                </tr>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </Card>

            {origens.length ? (
              <Card className="p-4">
                <h2 className="font-semibold">O que conta como rede social</h2>
                <p className="mt-0.5 text-sm text-zinc-500">São as origens que os vendedores marcam no ssOtica. Clique pra incluir ou tirar.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {origens.map(([o, s]) => {
                    const on = ehSocial(o, marcadas);
                    return (
                      <button key={o} aria-pressed={on} onClick={() => void alternar(o)} title={fmtBRL(s.v)} className={`rounded-lg border px-2.5 py-1.5 text-sm ${on ? "border-blue-600 bg-blue-600/10 font-medium text-blue-800 dark:text-blue-200" : "border-zinc-300 text-zinc-600 dark:border-white/10 dark:text-zinc-400"}`}>
                        {on ? "✓ " : ""}{o[0] + o.slice(1).toLowerCase()} <span className="tabular-nums opacity-70">{fmtInt(s.n)}</span>
                      </button>
                    );
                  })}
                </div>
              </Card>
            ) : null}
          </>
        ) : null}
      </div>

      {painel && dados ? (
        <PainelTokens
          clientes={clientes}
          lojas={dados.lojas}
          onClose={() => {
            setPainel(false);
            void buscar().catch((e: Error) => setErro(e.message));
          }}
          onSaved={(contas) => {
            setPainel(false);
            void atualizar([...new Set(contas)]);
          }}
        />
      ) : null}
    </div>
  );
}
