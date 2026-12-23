"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { usePriorityOptions } from "@/lib/priority-context";
import { calendarSP, cpaOf, cpaSortKey, ritmoOf, type CpaPeriod } from "@/lib/estrategia/calc";
import { CPA_ALTO, MES_FAIXA, acimaDoIdeal, metaDoMes, metaGeral, ofertaDaConta, tiposDaConta, type MetaDoMes, type MetaGeral, type OfertaDaConta, type TipoConta } from "@/lib/estrategia/resumo";
import { SPEED_CPA_ACCEPTABLE } from "@/lib/meta/speed";
import type { ColunaOferta } from "@/lib/offers/obrigatorias";
import { FichaLateral } from "./acompanhamento";
import { AvisarGestores, type Metrica } from "./avisar-gestores";
import type { OfertaKind } from "@/lib/estrategia/demandas-gestor";
import { Btn, fmtBRL, fmtCpa } from "./ui";
import type { Linha } from "./use-carteira";

// Dez/2026: Início do estrategista — quantas contas estão em cada situação (Prioridades, CPA, Investimento, Ofertas,
// Gestores). Clicar num número abre as contas daquele tipo no painel da direita, sem sair do resumo. Embaixo, todas as
// contas separadas por prioridade.

const COLS: Array<{ id: ColunaOferta; label: string }> = [
  { id: "geral", label: "Geral" },
  { id: "promo", label: "Promo" },
  { id: "exame", label: "Exame" },
];
const SEM_RESP = "Sem responsável";
const ORDEM_PRIO = ["inauguracao", "critica", "alta", "__none", "media", "baixa"];

const VERM = "text-red-600 dark:text-red-400";
const AMAR = "text-amber-600 dark:text-amber-400";
const VERDE = "text-emerald-600 dark:text-emerald-400";
const NEUTRO = "text-zinc-900 dark:text-zinc-100";
const APAGADO = "text-zinc-500 dark:text-zinc-400";

const TIPOS_CPA: Array<{ id: TipoConta; label: string; cor: string; soSeTiver?: boolean }> = [
  { id: "cpa_hoje", label: "CPA alto hoje", cor: VERM },
  { id: "cpa_ontem", label: "CPA alto ontem", cor: VERM },
  { id: "cpa_u3", label: "CPA alto nos últimos 3 dias", cor: VERM },
  { id: "cpa_pouco", label: "Pouco acima do ideal hoje", cor: AMAR },
  { id: "cpa_sem", label: "Sem conversa ainda hoje", cor: AMAR, soSeTiver: true },
  { id: "cpa_ok", label: "Dentro do ideal hoje", cor: VERDE },
];
const TIPOS_INV: Array<{ id: TipoConta; label: string; cor: string }> = [
  { id: "inv_atrasada", label: "Atrasadas no mês", cor: AMAR },
  { id: "inv_adiantada", label: "Adiantadas no mês", cor: AMAR },
  { id: "inv_ok", label: "Em dia", cor: VERDE },
  { id: "inv_baixo", label: "Orçamento diário baixo", cor: VERM },
  { id: "inv_zero", label: "Sem gasto hoje", cor: VERM },
];
// Metas do mês (régua da Speed)
const METAS_CPA: Array<{ id: NonNullable<MetaDoMes["cpa"]>; label: string; cor: string }> = [
  { id: "ok", label: "Na meta", cor: VERDE },
  { id: "acceptable", label: "Aceitável", cor: AMAR },
  { id: "high", label: "Acima da meta", cor: VERM },
];
const METAS_INV: Array<{ id: NonNullable<MetaDoMes["invest"]>; label: string; cor: string; cobra?: Metrica[] }> = [
  { id: "ok", label: "Na meta", cor: VERDE },
  { id: "below", label: "Abaixo da meta", cor: VERM, cobra: ["invest"] },
  { id: "above", label: "Acima da meta", cor: AMAR, cobra: ["acima"] },
];
const METAS_DUAS: Array<{ id: MetaGeral; label: string; cor: string; cobra?: Metrica[] }> = [
  { id: "na_meta", label: "Conta na meta", cor: VERDE },
  { id: "falta_cpa", label: "Só o CPA fora", cor: AMAR, cobra: ["cpa"] },
  { id: "falta_invest", label: "Só o investimento fora", cor: AMAR },
  { id: "fora_duas", label: "Fora nas duas", cor: VERM },
];
const COBRA_INV: Partial<Record<TipoConta, Metrica[]>> = { inv_atrasada: ["invest"], inv_adiantada: ["acima"], inv_baixo: ["diario"] };
const LABEL_TIPO = Object.fromEntries([...TIPOS_CPA, ...TIPOS_INV].map((t) => [t.id, t.label])) as Record<TipoConta, string>;

interface Item {
  l: Linha;
  gestor: string;
  prio: string;
  tipos: Set<TipoConta>;
  ofertas: Record<ColunaOferta, OfertaDaConta>;
  gap: number | null; // positivo = atrasada
  score: number; // pior CPA de hoje primeiro
  meta: MetaDoMes;
  geral: MetaGeral | null;
}
// Cada número do card da conta.
type Foco = "mcpa" | "minv" | "h" | "o" | "u3" | "ritmo" | "inv" | "orc" | ColunaOferta;
const FOCO_TIPO: Record<TipoConta, Foco> = {
  cpa_hoje: "h", cpa_ontem: "o", cpa_u3: "u3", cpa_pouco: "h", cpa_sem: "h", cpa_ok: "h",
  inv_atrasada: "ritmo", inv_adiantada: "ritmo", inv_ok: "ritmo", inv_baixo: "orc", inv_zero: "inv",
};
// Com uma métrica escolhida, o resto fica embaçado; passar o mouse (ou chegar pelo teclado) mostra de novo.
// No celular não há mouse: lá só apaga, sem embaçar.
const EMBACA = "opacity-45 blur-[2px] [@media(hover:none)]:opacity-60 [@media(hover:none)]:blur-none transition-[filter,opacity] hover:opacity-100 hover:blur-none focus-visible:opacity-100 focus-visible:blur-none focus-within:opacity-100 focus-within:blur-none";
// O que o painel da direita está mostrando. A regra roda de novo a cada atualização dos números.
interface Selecao {
  key: string;
  titulo: string;
  filtro: (i: Item) => boolean;
  period?: CpaPeriod; // CPA que vai na cobrança do gestor
  cobra?: Metrica[]; // assuntos já marcados na cobrança (sem isto: investimento e CPA)
  col?: ColunaOferta; // cobrança de uma oferta só
  ordem?: (i: Item) => number; // maior primeiro (sem isto: pior CPA de hoje)
  foco?: Foco; // número que fica em evidência no card da conta (sem isto: todos iguais)
}

const nContas = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
const pctDe = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : "0%");
const real0 = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);

function corAcima(acima: number | null): string {
  if (acima == null) return APAGADO;
  return acima > CPA_ALTO ? VERM : acima > 2 ? AMAR : NEUTRO;
}
function ritmoTxt(gap: number | null): string {
  if (gap == null) return "sem verba";
  if (Math.abs(gap) < 10) return "em dia";
  return `${real0(Math.abs(gap))} ${gap > 0 ? "atrasada" : "adiantada"}`;
}

function OfertaTxt({ o, ideal }: { o: OfertaDaConta; ideal: number | null }) {
  if (o.situacao === "sem_leitura") return <span className={APAGADO}>sem leitura</span>;
  if (o.situacao === "nao_cobra") return <span className={APAGADO}>não anuncia</span>;
  if (o.situacao === "pausada") return <span className={`font-medium ${AMAR}`}>Pausada</span>;
  if (o.situacao === "sem") return <span className={APAGADO}>Não tem</span>;
  const c = cpaOf(o.metric);
  if (c == null) return <span>Ativa, sem gasto</span>;
  return <span className={corAcima(acimaDoIdeal(o.metric, ideal))}>{fmtCpa(c)}</span>;
}

function CpaTxt({ l, period, className = "" }: { l: Linha; period: CpaPeriod; className?: string }) {
  const s = l.nums?.periods[period];
  if (!s) return <span className={APAGADO}>—</span>;
  return <span className={`${corAcima(acimaDoIdeal(s, l.cpaTarget))} ${className}`}>{fmtCpa(cpaOf(s))}</span>;
}

function IconExterno() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

function Bloco({ titulo, children, nota }: { titulo: string; children: ReactNode; nota?: string }) {
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-zinc-200 bg-white px-5 pt-4 pb-3 dark:border-white/10 dark:bg-[#0D1830]">
      <h2 className="mb-2 font-display text-lg font-bold">{titulo}</h2>
      {children}
      {nota ? <p className="mt-auto pt-3 pb-1 text-xs text-zinc-500 dark:text-zinc-400">{nota}</p> : null}
    </section>
  );
}

export function ResumoCarteira({ linhas, dataAt, onSalvo }: { linhas: Linha[]; dataAt: number | null; onSalvo: () => void }) {
  const { options } = usePriorityOptions();
  const [sel, setSel] = useState<Selecao | null>(null);
  const [prioLista, setPrioLista] = useState(""); // filtro da lista de baixo
  const [ficha, setFicha] = useState<Linha | null>(null);
  const [cobrar, setCobrar] = useState<Item[] | null>(null);

  // O ritmo usa o dia em que os números foram buscados (igual ao Acompanhamento).
  const cal = useMemo(() => calendarSP(dataAt ? new Date(dataAt) : undefined), [dataAt]);
  const itens = useMemo<Item[]>(
    () =>
      linhas
        .map((l) => ({ l, meta: metaDoMes(l, dataAt ? new Date(dataAt) : undefined) }))
        .map(({ l, meta }) => ({
          l,
          meta,
          geral: metaGeral(meta),
          gestor: l.responsible ?? SEM_RESP,
          prio: l.priority && ORDEM_PRIO.includes(l.priority) ? l.priority : "__none",
          tipos: tiposDaConta(l, cal),
          ofertas: { geral: ofertaDaConta(l, "geral"), promo: ofertaDaConta(l, "promo"), exame: ofertaDaConta(l, "exame") },
          gap: l.nums ? ritmoOf(l.monthly, l.nums.untilYesterday, cal).gap : null,
          score: cpaSortKey(cpaOf(l.nums?.periods.h), l.cpaTarget),
        }))
        .sort((a, b) => b.score - a.score || a.l.name.localeCompare(b.l.name, "pt-BR")),
    [linhas, cal, dataAt],
  );

  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !ficha && !cobrar && setSel(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sel, ficha, cobrar]);

  const conta = (f: (i: Item) => boolean) => itens.filter(f).length;
  const abrir = (s: Selecao) => setSel((cur) => (cur?.key === s.key ? null : s));
  const prioDe = (id: string) => {
    const o = options.find((x) => x.id === id);
    return { label: o?.label ?? "Sem prioridade", color: o?.color };
  };
  const prios = ORDEM_PRIO.map((id) => ({ id, ...prioDe(id), n: conta((i) => i.prio === id) })).filter((p) => p.n > 0 || !["inauguracao", "__none"].includes(p.id));

  const gestores = useMemo(() => {
    const nomes = [...new Set(itens.map((i) => i.gestor))];
    return nomes
      .map((nome) => {
        const dele = itens.filter((i) => i.gestor === nome);
        const altos = dele.filter((i) => i.tipos.has("cpa_hoje")).length;
        return { nome, n: dele.length, altos, taxa: altos / dele.length };
      })
      .sort((a, b) => Number(a.nome === SEM_RESP) - Number(b.nome === SEM_RESP) || b.taxa - a.taxa || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [itens]);

  // Leitura de ofertas mais antiga entre as contas (é a que limita a confiança do bloco).
  const lidoEm = itens.map((i) => i.l.offersAt).filter((x): x is string => !!x).sort()[0] ?? null;
  const janela = itens.map((i) => i.l.offers?.metrics).find((m) => m?.since && m?.until);
  const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  const notaOfertas = [
    "Em número de contas.",
    janela ? `Custo de ${dm(janela.since)} a ${dm(janela.until)}.` : null,
    lidoEm
      ? `Lido em ${new Date(lidoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`
      : "Ainda sem leitura das ofertas.",
  ]
    .filter(Boolean)
    .join(" ");

  // Linha clicável "tipo … N contas"
  const linhaTipo = (s: Selecao, label: ReactNode, cor: string, n = conta(s.filtro)) => {
    const on = sel?.key === s.key;
    return (
      <button
        key={s.key}
        onClick={() => abrir(s)}
        aria-pressed={on}
        className={`-mx-2 flex min-h-11 items-center justify-between gap-3 border-t border-zinc-100 px-2 text-left text-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-white/[0.07] ${
          on ? "bg-blue-600/10 dark:bg-blue-400/15" : `hover:bg-zinc-50 dark:hover:bg-white/[0.04] ${sel ? EMBACA : ""}`
        }`}
      >
        <span className="min-w-0 font-medium">{label}</span>
        <span className="shrink-0 text-sm text-zinc-500 tabular-nums dark:text-zinc-400">
          <b className={`text-xl ${n ? cor : APAGADO}`}>{n}</b>
          <span className="sr-only"> {n === 1 ? "conta" : "contas"},</span>
          <span aria-hidden="true" className="px-2 text-zinc-300 dark:text-white/20">|</span>
          <span className="inline-block min-w-9 text-right">{pctDe(n, itens.length)}</span>
        </span>
      </button>
    );
  };
  // Número clicável dentro das tabelas
  const num = (s: Selecao, cor = "", taxa?: string) => {
    const n = conta(s.filtro);
    const on = sel?.key === s.key;
    // só embaça número a número na tabela do que foi escolhido; as outras tabelas embaçam inteiras
    const embaca = sel && !on && sel.key.split(":")[0] === s.key.split(":")[0] ? EMBACA : "";
    if (!n) return <span className={`${APAGADO} ${embaca}`}>0</span>;
    return (
      <button
        onClick={() => abrir(s)}
        aria-pressed={on}
        aria-label={`${s.titulo}: ${nContas(n)}`}
        className={`-ml-2 min-h-9 min-w-9 rounded-lg px-2 text-left font-semibold underline decoration-zinc-400/50 underline-offset-4 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-white/5 ${
          on ? "bg-blue-600/10 dark:bg-blue-400/15" : embaca
        } ${cor}`}
      >
        {n}
        {taxa ? <span className="ml-1.5 font-normal text-zinc-500 no-underline dark:text-zinc-400">| {taxa}</span> : null}
      </button>
    );
  };

  const foco = sel?.foco;
  // Um número do card: o escolhido ganha destaque, os outros embaçam.
  const celula = (id: Foco, rotulo: string, valor: ReactNode) => (
    <div key={id} className={`min-w-0 rounded-lg px-2 py-1 ${!foco ? "" : foco === id ? "bg-blue-600/10 font-bold dark:bg-blue-400/15" : EMBACA}`}>
      <dt className="font-normal">{rotulo}</dt>
      <dd className={foco === id ? "text-base leading-snug" : ""}>{valor}</dd>
    </div>
  );

  const ordem = sel?.ordem;
  const noPainel = sel ? itens.filter(sel.filtro).sort((a, b) => (ordem ? ordem(b) - ordem(a) : 0)) : [];
  const mesNome = new Date(`${cal.monthStart}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
  const semMeta = conta((i) => i.l.priority !== "inauguracao" && !i.geral);
  const grupos = prios.filter((p) => p.n > 0 && (!prioLista || prioLista === p.id));
  const th = "py-2 pr-3 text-left text-xs font-medium text-zinc-500 dark:text-zinc-400";
  const td = "border-t border-zinc-100 py-2 pr-3 align-middle dark:border-white/[0.07]";

  return (
    <div className={`flex flex-col gap-4 ${sel || ficha ? "xl:pr-[26rem]" : ""}`}>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17.5rem),1fr))]">
        <Bloco titulo="Prioridades">
          {prios.map((p) =>
            linhaTipo(
              { key: `prio:${p.id}`, titulo: `Prioridade: ${p.label}`, filtro: (i) => i.prio === p.id },
              <span className="inline-flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-400" style={p.color ? { backgroundColor: p.color } : undefined} aria-hidden="true" />
                {p.label}
              </span>,
              NEUTRO,
              p.n,
            ),
          )}
        </Bloco>
        <Bloco titulo="CPA">
          {TIPOS_CPA.map((t) => {
            const filtro = (i: Item) => i.tipos.has(t.id);
            if (t.soSeTiver && !conta(filtro)) return null;
            return linhaTipo({ key: t.id, titulo: t.label, filtro, period: t.id === "cpa_ontem" ? "o" : t.id === "cpa_u3" ? "u3" : "h", cobra: ["cpa"], foco: FOCO_TIPO[t.id] }, t.label, t.cor);
          })}
        </Bloco>
        <Bloco titulo="Investimento">
          {TIPOS_INV.map((t) => linhaTipo({ key: t.id, titulo: t.label, filtro: (i) => i.tipos.has(t.id), cobra: COBRA_INV[t.id], foco: FOCO_TIPO[t.id] }, t.label, t.cor))}
        </Bloco>
      </div>

      <Bloco
        titulo={`Metas de ${mesNome}`}
        nota={
          cal.day === 1
            ? "A meta de investimento começa a contar no dia 02."
            : `Mesma regra da Speed. CPA do mês: aceitável até ${fmtBRL(SPEED_CPA_ACCEPTABLE)} acima do ideal. Investimento: gasto até ontem contra o ideal até hoje, com 2% de folga.${semMeta ? ` ${nContas(semMeta)} sem dado, verba ou CPA ideal.` : ""}`
        }
      >
        <div className="grid gap-x-8 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
          <div className="flex min-w-0 flex-col">
            <h3 className="pb-1.5 text-sm font-medium text-zinc-500 dark:text-zinc-400">CPA</h3>
            {METAS_CPA.map((t) =>
              linhaTipo({ key: `meta:cpa:${t.id}`, titulo: `CPA do mês: ${t.label.toLowerCase()}`, filtro: (i) => i.meta.cpa === t.id, period: "m", cobra: ["cpa"], foco: "mcpa", ordem: (i) => i.meta.cpaDiff ?? 0 }, t.label, t.cor),
            )}
          </div>
          <div className="flex min-w-0 flex-col">
            <h3 className="pb-1.5 text-sm font-medium text-zinc-500 dark:text-zinc-400">Investimento</h3>
            {METAS_INV.map((t) =>
              linhaTipo({ key: `meta:inv:${t.id}`, titulo: `Investimento do mês: ${t.label.toLowerCase()}`, filtro: (i) => i.meta.invest === t.id, period: "m", cobra: t.cobra, foco: "minv", ordem: (i) => Math.abs(i.meta.desvio ?? 0) }, t.label, t.cor),
            )}
          </div>
          <div className="flex min-w-0 flex-col">
            <h3 className="pb-1.5 text-sm font-medium text-zinc-500 dark:text-zinc-400">As duas juntas</h3>
            {METAS_DUAS.map((t) =>
              linhaTipo({ key: `meta:duas:${t.id}`, titulo: t.label, filtro: (i) => i.geral === t.id, period: "m", cobra: t.cobra, ordem: (i) => i.meta.cpaDiff ?? 0 }, t.label, t.cor),
            )}
          </div>
        </div>
      </Bloco>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,27rem),1fr))]">
        <Bloco titulo="Ofertas" nota={notaOfertas}>
          <div className={`relative overflow-x-auto ${sel && !sel.key.startsWith("of:") ? EMBACA : ""}`}>
            <table className="w-full min-w-[24rem] text-sm tabular-nums">
              <thead>
                <tr>
                  <th scope="col" className={th}>Oferta</th>
                  <th scope="col" className={th}>Ativa</th>
                  <th scope="col" className={th}>Pausada</th>
                  <th scope="col" className={th}>Sem anúncio</th>
                  <th scope="col" className={th}>Custo alto</th>
                </tr>
              </thead>
              <tbody>
                {COLS.map((c) => {
                  const s = (k: string, titulo: string, f: (o: OfertaDaConta) => boolean): Selecao => ({ key: `of:${c.id}:${k}`, titulo: `${c.label}: ${titulo}`, filtro: (i) => f(i.ofertas[c.id]), foco: c.id, ...(k === "pausada" || k === "sem" ? { cobra: ["oferta"], col: c.id } : k === "alto" ? { cobra: ["cpa"] } : {}) });
                  return (
                    <tr key={c.id}>
                      <th scope="row" className={`${td} text-left font-semibold`}>{c.label}</th>
                      <td className={td}>{num(s("ativa", "ativa", (o) => o.situacao === "ativa"))}</td>
                      <td className={td}>{num(s("pausada", "pausada", (o) => o.situacao === "pausada"), AMAR)}</td>
                      <td className={td}>{num(s("sem", "sem anúncio", (o) => o.situacao === "sem"), AMAR)}</td>
                      <td className={td}>{num(s("alto", "custo alto", (o) => o.alto), VERM)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Bloco>
        <Bloco titulo="Desempenho dos gestores">
          <div className={`relative overflow-x-auto ${sel && !sel.key.startsWith("g:") ? EMBACA : ""}`}>
            <table className="w-full min-w-[26rem] text-sm tabular-nums">
              <thead>
                <tr>
                  <th scope="col" className={th}>Gestor</th>
                  <th scope="col" className={th}>Contas</th>
                  <th scope="col" className={th}>Críticas</th>
                  <th scope="col" className={th}>CPA alto hoje</th>
                  <th scope="col" className={th}>CPA alto 3 dias</th>
                  <th scope="col" className={th}>Atrasadas</th>
                </tr>
              </thead>
              <tbody>
                {gestores.map((g) => {
                  const s = (k: string, titulo: string, f: (i: Item) => boolean, period?: CpaPeriod, cobra?: Metrica[], foco?: Foco): Selecao => ({ key: `g:${g.nome}:${k}`, titulo: `${g.nome}: ${titulo}`, filtro: (i) => i.gestor === g.nome && f(i), period, cobra, foco });
                  return (
                    <tr key={g.nome}>
                      <th scope="row" className={`${td} text-left font-semibold`}>{g.nome}</th>
                      <td className={td}>{num(s("todas", "todas as contas", () => true))}</td>
                      <td className={td}>{num(s("critica", "críticas", (i) => i.prio === "critica"))}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        {num(s("hoje", "CPA alto hoje", (i) => i.tipos.has("cpa_hoje"), "h", ["cpa"], "h"), VERM, pctDe(g.altos, g.n))}
                      </td>
                      <td className={td}>{num(s("u3", "CPA alto nos últimos 3 dias", (i) => i.tipos.has("cpa_u3"), "u3", ["cpa"], "u3"), VERM)}</td>
                      <td className={td}>{num(s("atrasada", "atrasadas no mês", (i) => i.tipos.has("inv_atrasada"), undefined, ["invest"], "ritmo"), AMAR)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Bloco>
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        CPA alto: mais de {real0(CPA_ALTO)} acima do ideal. Atrasada ou adiantada: {real0(MES_FAIXA)} ou mais de diferença do previsto até ontem. Orçamento baixo: menos de 60% do ritmo médio.
        Contas em inauguração não entram em CPA nem em ritmo.
      </p>

      <section className="min-w-0 pt-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <h2 className="font-display text-xl font-bold">Contas</h2>
          <div role="group" aria-label="Filtrar por prioridade" className="flex flex-wrap gap-1.5">
            {[{ id: "", label: "Todas", n: itens.length }, ...prios.filter((p) => p.n > 0)].map((p) => {
              const on = prioLista === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setPrioLista(p.id)}
                  aria-pressed={on}
                  className={`h-10 rounded-lg border px-3.5 text-sm font-medium transition-colors ${
                    on
                      ? "border-blue-600 bg-blue-600 text-white dark:border-blue-100 dark:bg-blue-100 dark:text-[#0B1A33]"
                      : "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-300 dark:hover:bg-white/5"
                  }`}
                >
                  {p.label} <b className="tabular-nums">{p.n}</b>
                </button>
              );
            })}
          </div>
        </div>
        {grupos.map((g) => (
          <div key={g.id} className="pt-6">
            <h3 className="flex items-center gap-2.5 text-base font-semibold">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-400" style={g.color ? { backgroundColor: g.color } : undefined} aria-hidden="true" />
              {g.label}
            </h3>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[62rem] table-fixed text-sm tabular-nums">
                <colgroup>
                  {["21%", "11%", "9%", "12%", "14%", "9.5%", "9.5%", "9%", "5%"].map((w, i) => (
                    <col key={i} style={{ width: w }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {["Conta", "CPA hoje", "3 dias", "Investido hoje", "Ritmo do mês", "Geral", "Promo", "Exame"].map((c) => (
                      <th key={c} scope="col" className={th}>{c}</th>
                    ))}
                    <th scope="col" className={th}><span className="sr-only">Ficha</span></th>
                  </tr>
                </thead>
                <tbody>
                  {itens
                    .filter((i) => i.prio === g.id)
                    .map((i) => (
                      <tr key={i.l.id} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03]">
                        <th scope="row" className={`${td} text-left font-normal`}>
                          <a href={adsManagerUrl(i.l.id)} target="_blank" rel="noopener noreferrer" title={`${i.l.name} — abrir no Gerenciador`} className="block truncate font-semibold hover:text-blue-600 hover:underline dark:hover:text-blue-400">
                            {i.l.name}
                          </a>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">{i.gestor}</span>
                        </th>
                        <td className={td}>
                          <div className="text-[15px] font-bold"><CpaTxt l={i.l} period="h" /></div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">{i.l.cpaTarget != null ? `ideal ${fmtBRL(i.l.cpaTarget)}` : "sem ideal"}</div>
                        </td>
                        <td className={td}><CpaTxt l={i.l} period="u3" /></td>
                        <td className={td}>
                          <div className={i.tipos.has("inv_zero") ? `font-semibold ${VERM}` : ""}>{i.l.nums ? fmtBRL(i.l.nums.todaySpend) : "—"}</div>
                          <div className={`text-xs ${i.tipos.has("inv_baixo") ? VERM : "text-zinc-500 dark:text-zinc-400"}`}>{i.l.dailyBudget != null ? `de ${real0(i.l.dailyBudget)}/dia` : "orçamento —"}</div>
                        </td>
                        <td className={`${td} ${i.tipos.has("inv_atrasada") ? AMAR : ""}`}>{ritmoTxt(i.gap)}</td>
                        {COLS.map((c) => (
                          <td key={c.id} className={td}><OfertaTxt o={i.ofertas[c.id]} ideal={i.l.cpaTarget} /></td>
                        ))}
                        <td className={`${td} pr-0 text-right`}><Btn small onClick={() => setFicha(i.l)}>Ficha</Btn></td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>

      {sel ? (
        <aside
          role="dialog"
          aria-label={sel.titulo}
          style={{ paddingTop: "env(safe-area-inset-top)" }}
          className="fixed top-0 right-0 bottom-0 z-40 flex w-full flex-col border-l border-zinc-200 bg-white shadow-2xl md:top-14 md:max-w-[25rem] md:!pt-0 dark:border-white/10 dark:bg-[#0D1830]"
        >
          <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-3.5 dark:border-white/10">
            <div className="min-w-0">
              <h2 className="font-display text-lg leading-tight font-bold">{sel.titulo}</h2>
              <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{nContas(noPainel.length)}, {pctDe(noPainel.length, itens.length)} da carteira</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {noPainel.length > 1 ? <Btn onClick={() => setCobrar(noPainel)}>Cobrar todos</Btn> : null}
              <button onClick={() => setSel(null)} aria-label="Fechar" className="h-9 w-9 rounded-lg text-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5">✕</button>
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto pb-6">
            {noPainel.map((i) => {
              const p = prioDe(i.prio);
              const outras = [...i.tipos].filter((t) => t !== sel.key && (t === "cpa_u3" || t === "inv_baixo" || t === "inv_zero")).map((t) => LABEL_TIPO[t]);
              return (
                <li key={i.l.id} className="border-b border-zinc-100 px-5 py-4 dark:border-white/[0.07]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <a
                        href={adsManagerUrl(i.l.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Abrir no Gerenciador de Anúncios"
                        className="inline-flex items-start gap-1.5 font-semibold hover:text-blue-600 hover:underline dark:hover:text-blue-300"
                      >
                        {i.l.name}
                        <span className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-300"><IconExterno /></span>
                      </a>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="h-2 w-2 rounded-full bg-zinc-400" style={p.color ? { backgroundColor: p.color } : undefined} aria-hidden="true" />
                        {p.label}, {i.gestor}
                      </div>
                    </div>
                    <div className={`shrink-0 text-right tabular-nums ${foco && foco !== "h" ? EMBACA : ""}`}>
                      <div className="text-lg leading-tight font-bold"><CpaTxt l={i.l} period="h" /></div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">hoje, ideal {fmtBRL(i.l.cpaTarget)}</div>
                    </div>
                  </div>
                  <dl className="mt-3 -mx-2 grid grid-cols-3 gap-y-1 text-sm tabular-nums [&_dt]:text-xs [&_dt]:text-zinc-500 dark:[&_dt]:text-zinc-400">
                    {sel.key.startsWith("meta:") ? (
                      <>
                        {celula(
                          "mcpa",
                          "CPA do mês",
                          <>
                            <span className={i.meta.cpa === "high" ? VERM : i.meta.cpa === "acceptable" ? AMAR : i.meta.cpa ? VERDE : ""}>{fmtCpa(i.meta.cpaMes)}</span>
                            <span className="block text-xs font-normal text-zinc-500 dark:text-zinc-400">{i.l.cpaTarget != null ? `ideal ${fmtBRL(i.l.cpaTarget)}` : "sem ideal"}</span>
                          </>,
                        )}
                        <div className={`col-span-2 min-w-0 rounded-lg px-2 py-1 ${!foco ? "" : foco === "minv" ? "bg-blue-600/10 font-bold dark:bg-blue-400/15" : EMBACA}`}>
                          <dt className="font-normal">Investido até ontem</dt>
                          <dd className={foco === "minv" ? "text-base leading-snug" : ""}>
                            <span className={i.meta.invest === "below" ? VERM : i.meta.invest === "above" ? AMAR : i.meta.invest ? VERDE : ""}>{i.meta.gasto != null ? real0(i.meta.gasto) : "—"}</span>
                            <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                              {i.meta.idealHoje != null ? ` ideal ${real0(i.meta.idealHoje)}, mês ${real0(i.l.monthly ?? 0)}` : " sem verba cadastrada"}
                            </span>
                          </dd>
                        </div>
                      </>
                    ) : null}
                    {celula("o", "Ontem", <CpaTxt l={i.l} period="o" />)}
                    {celula("u3", "3 dias", <CpaTxt l={i.l} period="u3" />)}
                    {celula("ritmo", "Ritmo do mês", <span className={i.tipos.has("inv_atrasada") ? AMAR : ""}>{ritmoTxt(i.gap)}</span>)}
                    {COLS.map((c) => celula(c.id, c.label, <OfertaTxt o={i.ofertas[c.id]} ideal={i.l.cpaTarget} />))}
                    {celula("inv", "Investido hoje", <span className={i.tipos.has("inv_zero") ? VERM : ""}>{i.l.nums ? fmtBRL(i.l.nums.todaySpend) : "—"}</span>)}
                    {celula("orc", "Orçamento", <span className={i.tipos.has("inv_baixo") ? VERM : ""}>{i.l.dailyBudget != null ? `${real0(i.l.dailyBudget)}/dia` : "—"}</span>)}
                  </dl>
                  {outras.length ? <p className={`mt-2 text-xs ${VERM}`}>Também: {outras.join(", ").toLowerCase().replace(/cpa/g, "CPA")}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Btn onClick={() => setCobrar([i])}>Cobrar gestor</Btn>
                    <Btn onClick={() => setFicha(i.l)}>Ficha</Btn>
                    <a
                      href={adsManagerUrl(i.l.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-white/10 dark:bg-[#14223F] dark:hover:bg-white/5"
                    >
                      Gerenciador <IconExterno />
                    </a>
                  </div>
                </li>
              );
            })}
            {noPainel.length === 0 ? <li className="px-5 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">Nenhuma conta nessa situação agora.</li> : null}
          </ul>
        </aside>
      ) : null}

      {ficha ? <FichaLateral l={ficha} onClose={() => setFicha(null)} onSaved={onSalvo} /> : null}
      {cobrar ? (
        <AvisarGestores
          linhas={cobrar.map(({ l }) => {
            const s = l.nums?.periods[sel?.period ?? "h"] ?? null;
            return { l, cpa: s ? cpaOf(s) : null, spend: s?.spend ?? null, leads: s?.results ?? null };
          })}
          periodLabel={sel?.period === "o" ? "ontem" : sel?.period === "u3" ? "últimos 3 dias" : sel?.period === "m" ? "este mês" : "hoje"}
          dataAt={dataAt}
          metricasIniciais={sel?.cobra}
          ofertasFaltando={Object.fromEntries(
            cobrar.map(({ l, ofertas }) => [
              l.id,
              COLS.filter((c) => (!sel?.col || sel.col === c.id) && ["pausada", "sem"].includes(ofertas[c.id].situacao)).map((c): OfertaKind => (c.id === "geral" && l.priority === "inauguracao" ? "inauguracao" : c.id)),
            ]),
          )}
          onClose={() => setCobrar(null)}
        />
      ) : null}
    </div>
  );
}
