"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { usePriorityOptions } from "@/lib/priority-context";
import { calendarSP, cpaOf, ritmoOf, type Sum } from "@/lib/estrategia/calc";
import {
  CRITICO_INVEST,
  CRITICO_MES,
  ORDEM_MOTIVO,
  acimaDoIdeal,
  cpaDaConta,
  metaDoMes,
  metaGeral,
  motivosDaConta,
  ofertaDaConta,
  ofertaFalta,
  orcamentoBaixo,
  type ClasseCpa,
  type MetaDoMes,
  type MetaGeral,
  type Motivo,
  type OfertaDaConta,
} from "@/lib/estrategia/resumo";
import type { ColunaOferta } from "@/lib/offers/obrigatorias";
import type { OfertaKind } from "@/lib/estrategia/demandas-gestor";
import { FichaLateral } from "./acompanhamento";
import { AvisarGestores, type Metrica } from "./avisar-gestores";
import { Btn, fmtBRL, fmtCpa, hhmm } from "./ui";
import type { Linha } from "./use-carteira";
import { useConcluidas } from "./use-concluidas";

// Dez/2026: Início do estrategista, em duas abas.
//   Hoje: só as contas bem críticas (motivo e botão de cobrar), ofertas e gestores, com a carteira completa no topo. Tudo do dia, sem ontem nem 3 dias.
//   Mês:  metas de CPA e investimento. Quem está fora aparece primeiro; quem está na meta fica recolhido no fim.
// Clicar num número abre as contas dele no painel da direita. A lista completa de contas fica no Acompanhamento.

const COLS: Array<{ id: ColunaOferta; label: string }> = [
  { id: "geral", label: "Geral" },
  { id: "promo", label: "Promo" },
  { id: "exame", label: "Exame" },
];
const SEM_RESP = "Sem responsável";
const ORDEM_PRIO = ["inauguracao", "critica", "alta", "__none", "media", "baixa"];
const TOPO = 8; // aba Mês: contas mostradas antes do "ver mais"
const TOPO_HOJE = 5; // Resolver agora

const VERM = "text-red-600 dark:text-red-400";
const AMAR = "text-amber-600 dark:text-amber-400";
const VERDE = "text-emerald-600 dark:text-emerald-400";
const APAGADO = "text-zinc-500 dark:text-zinc-400";
const COR: Record<ClasseCpa, string> = { bom: VERDE, toleravel: AMAR, ruim: VERM };

const BARRA: Record<ClasseCpa | "sem", string> = { bom: "bg-emerald-500", toleravel: "bg-amber-400", ruim: "bg-red-500", sem: "bg-zinc-400 dark:bg-zinc-600" };

const MOTIVO: Record<Motivo, { label: string; cobra: Metrica[] }> = {
  zero: { label: "Sem gasto", cobra: ["zero"] },
  cpa: { label: "CPA muito alto hoje", cobra: ["cpa"] },
  mes: { label: "Ruim hoje e no mês", cobra: ["cpa"] },
  invest: { label: "Investimento baixo", cobra: ["invest", "diario"] },
};
const CLASSES: Array<{ id: ClasseCpa | "sem"; label: string }> = [
  { id: "bom", label: "Boa" },
  { id: "toleravel", label: "Tolerável" },
  { id: "ruim", label: "Ruim" },
  { id: "sem", label: "Sem avaliação" }, // sem gasto, sem conversa ainda, sem ideal ou inauguração
];

// Aba Mês → Gestores no mês
const COLS_GESTOR: Array<{ key: string; label: string; f: (i: Item) => boolean; cor: string; foco: Foco; cobra?: Metrica[]; inicio?: boolean }> = [
  { key: "cpa:bom", label: "Dentro", f: (i) => i.meta.cpa === "bom", cor: VERDE, foco: "mcpa", inicio: true },
  { key: "cpa:tol", label: "Tolerável", f: (i) => i.meta.cpa === "toleravel", cor: AMAR, foco: "mcpa", cobra: ["cpa"] },
  { key: "cpa:total", label: "Total na meta", f: (i) => i.meta.cpa === "bom" || i.meta.cpa === "toleravel", cor: VERDE, foco: "mcpa" },
  { key: "cpa:ruim", label: "Fora", f: (i) => i.meta.cpa === "ruim", cor: VERM, foco: "mcpa", cobra: ["cpa"] },
  { key: "inv:ok", label: "Dentro", f: (i) => i.meta.invest === "ok", cor: VERDE, foco: "minv", inicio: true },
  { key: "inv:above", label: "Acima", f: (i) => i.meta.invest === "above", cor: AMAR, foco: "minv", cobra: ["acima"] },
  { key: "inv:total", label: "Total na meta", f: (i) => i.meta.invest === "ok" || i.meta.invest === "above", cor: VERDE, foco: "minv" },
  { key: "inv:below", label: "Abaixo", f: (i) => i.meta.invest === "below", cor: VERM, foco: "minv", cobra: ["invest"] },
];

type Aba = "hoje" | "mes";
type Per = "h" | "m"; // CPA de hoje ou do mês

interface Item {
  l: Linha;
  gestor: string;
  prio: string;
  ofertas: Record<ColunaOferta, OfertaDaConta>;
  gap: number | null; // positivo = atrasada
  baixo: boolean; // orçamento diário baixo
  hoje: ClasseCpa | null;
  meta: MetaDoMes;
  geral: MetaGeral | null;
}
type Foco = "h" | "mcpa" | "minv" | ColunaOferta;
// O que o painel da direita está mostrando. A regra roda de novo a cada atualização dos números.
interface Selecao {
  key: string;
  titulo: string;
  filtro: (i: Item) => boolean;
  per: Per; // CPA que vai na cobrança do gestor
  cobra?: Metrica[]; // assuntos já marcados na cobrança (sem isto: investimento e CPA)
  col?: ColunaOferta; // cobrança de uma oferta só
  custoDe?: ColunaOferta; // "está cara": a cobrança leva o custo da oferta, não o CPA geral da conta
  ordem?: (i: Item) => number; // maior primeiro (sem isto: pior CPA de hoje)
  foco?: Foco; // número em evidência no card da conta
}
interface Cobranca {
  itens: Item[];
  per: Per;
  soMes?: Set<string>; // contas que entraram pelo mês: a cobrança delas leva o CPA do mês
  cobra?: Metrica[];
  col?: ColunaOferta;
  custoDe?: ColunaOferta;
}

const nContas = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
const pctDe = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
const real0 = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);
// uma casa: "20,3%" fica claro que passou dos 20%
const pct1 = (v: number) => new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(v);
const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
function ritmoTxt(gap: number | null): string {
  if (gap == null) return "sem verba";
  if (Math.abs(gap) < 10) return "em dia";
  return `${real0(Math.abs(gap))} ${gap > 0 ? "atrasada" : "adiantada"}`;
}

// Por que o CPA de hoje ainda não dá pra julgar
function semAvaliacao({ l }: Item): string {
  if (l.priority === "inauguracao") return "inauguração";
  if (!l.nums) return "a Meta não respondeu";
  if (!l.cpaTarget) return "sem CPA ideal";
  return l.nums.todaySpend <= 0 ? "sem gasto" : `${real0(l.nums.todaySpend)}, ainda sem conversa`;
}

function OfertaTxt({ o }: { o: OfertaDaConta }) {
  if (o.situacao === "sem_leitura") return <span className={APAGADO}>sem leitura</span>;
  if (o.situacao === "nao_cobra") return <span className={APAGADO}>não anuncia</span>;
  if (o.situacao === "pausada") return <span className={`font-medium ${AMAR}`}>Pausada</span>;
  if (o.situacao === "sem") return <span className={`font-medium ${AMAR}`}>Não tem</span>;
  const c = cpaOf(o.metric);
  if (c == null) return <span>Ativa, sem gasto</span>;
  return <span className={o.classe ? COR[o.classe] : ""}>{fmtCpa(c)}</span>;
}

function CpaTxt({ l, s }: { l: Linha; s: Sum | null | undefined }) {
  if (!s) return <span className={APAGADO}>—</span>;
  const k = cpaDaConta(l, s);
  return <span className={k ? COR[k] : APAGADO}>{fmtCpa(cpaOf(s))}</span>;
}

function IconExterno() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
    </svg>
  );
}
function LinkGerenciador({ id, nome }: { id: string; nome: string }) {
  return (
    <a
      href={adsManagerUrl(id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir ${nome} no Gerenciador de Anúncios`}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-white/10 dark:bg-[#14223F] dark:hover:bg-white/5"
    >
      Abrir <IconExterno />
    </a>
  );
}
function Ponto({ cor }: { cor?: string }) {
  return <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-400" style={cor ? { backgroundColor: cor } : undefined} aria-hidden="true" />;
}

function Bloco({ titulo, extra, children, nota }: { titulo: ReactNode; extra?: ReactNode; children: ReactNode; nota?: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-zinc-200 bg-white px-5 pt-4 pb-3 dark:border-white/10 dark:bg-[#0D1830]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-lg font-bold">{titulo}</h2>
        {extra}
      </div>
      {children}
      {nota ? <p className="mt-auto pt-3 pb-1 text-xs text-zinc-500 dark:text-zinc-400">{nota}</p> : null}
    </section>
  );
}

// Botões lado a lado (aba e período)
function Segmentos<T extends string>({ rotulo, opcoes, valor, onChange, grande }: { rotulo: string; opcoes: Array<{ id: T; label: string }>; valor: T; onChange: (v: T) => void; grande?: boolean }) {
  return (
    <div role="group" aria-label={rotulo} className="flex rounded-lg bg-zinc-100 p-0.5 dark:bg-[#14223F]">
      {opcoes.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          aria-pressed={valor === o.id}
          className={`${grande ? "h-9 px-5" : "h-8 px-3"} rounded-md text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${
            valor === o.id ? "bg-white text-zinc-900 shadow-sm dark:bg-[#24375F] dark:text-white" : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const campo = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";
const verMais = "min-h-10 w-full border-t border-zinc-100 pt-2 text-left text-sm font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-white/[0.07] dark:text-blue-300";
const LS_ABA = "estr_inicio_aba";

export function ResumoCarteira({ linhas, dataAt, onSalvo }: { linhas: Linha[]; dataAt: number | null; onSalvo: () => void }) {
  const { options } = usePriorityOptions();
  // Esta tela só monta depois que a carteira carrega no navegador, então dá pra ler o que ficou lembrado direto aqui.
  const [aba, setAbaRaw] = useState<Aba>(() => {
    try {
      return window.localStorage.getItem(LS_ABA) === "mes" ? "mes" : "hoje";
    } catch {
      return "hoje";
    }
  });
  const [motivo, setMotivo] = useState<Motivo | "">("");
  const [prioFiltro, setPrioFiltro] = useState("");
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set()); // listas expandidas
  const [invFiltro, setInvFiltro] = useState<"" | "below" | "above">("");
  const [sel, setSel] = useState<Selecao | null>(null);
  const [ficha, setFicha] = useState<Linha | null>(null);
  const [cobrar, setCobrar] = useState<Cobranca | null>(null);
  const { contas: concluidas, erro: erroConcluir, mudar: mudarConcluida } = useConcluidas(dataAt);
  const [avisos, setAvisos] = useState<Record<string, string[]>>({});

  const setAba = (a: Aba) => {
    setAbaRaw(a);
    setSel(null);
    try {
      window.localStorage.setItem(LS_ABA, a);
    } catch {
      /* só nesta sessão */
    }
  };

  // O ritmo usa o dia em que os números foram buscados (igual ao Acompanhamento).
  const cal = useMemo(() => calendarSP(dataAt ? new Date(dataAt) : undefined), [dataAt]);
  const hora = useMemo(() => (dataAt ? Number(hhmm(dataAt).slice(0, 2)) : 0), [dataAt]);
  // Contas que a auditoria "CPA alto no dia" apontou hoje (11h30 e 15h30).
  useEffect(() => {
    let vivo = true;
    fetch("/api/estrategia/cpa-avisos", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => vivo && d.avisos && setAvisos(d.avisos as Record<string, string[]>))
      .catch(() => {}); // sem isso só some a etiqueta da auditoria
    return () => {
      vivo = false;
    };
  }, [dataAt]);

  const somaDe = (l: Linha, p: Per): Sum | null => l.nums?.periods[p] ?? null;

  const todos = useMemo<Item[]>(
    () =>
      linhas
        .map((l) => {
          const meta = metaDoMes(l, dataAt ? new Date(dataAt) : undefined);
          return {
            l,
            meta,
            geral: metaGeral(meta),
            gestor: l.responsible ?? SEM_RESP,
            prio: l.priority && ORDEM_PRIO.includes(l.priority) ? l.priority : "__none",
            ofertas: { geral: ofertaDaConta(l, "geral"), promo: ofertaDaConta(l, "promo"), exame: ofertaDaConta(l, "exame") },
            gap: l.nums ? ritmoOf(l.monthly, l.nums.untilYesterday, cal).gap : null,
            baixo: orcamentoBaixo(l, cal),
            hoje: cpaDaConta(l, l.nums?.periods.h),
          };
        })
        .sort((a, b) => (acimaDoIdeal(b.l.nums?.periods.h, b.l.cpaTarget) ?? -1e9) - (acimaDoIdeal(a.l.nums?.periods.h, a.l.cpaTarget) ?? -1e9) || a.l.name.localeCompare(b.l.name, "pt-BR")),
    [linhas, cal, dataAt],
  );
  const itens = prioFiltro ? todos.filter((i) => i.prio === prioFiltro) : todos;

  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !ficha && !cobrar && setSel(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sel, ficha, cobrar]);

  const conta = (f: (i: Item) => boolean) => itens.filter(f).length;
  const abrir = (s: Selecao) => setSel((cur) => (cur?.key === s.key ? null : s));
  const expandir = (k: string) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const prioDe = (id: string) => {
    const o = options.find((x) => x.id === id);
    return { label: o?.label ?? "Sem prioridade", color: o?.color as string | undefined };
  };
  const prios = ORDEM_PRIO.map((id) => ({ id, ...prioDe(id), n: todos.filter((i) => i.prio === id).length })).filter((p) => p.n > 0);

  // ---------- Resolver agora ----------
  // Dentro do mesmo motivo, o pior primeiro.
  const gravidade = ({ i, motivos }: { i: Item; motivos: Motivo[] }) =>
    motivos[0] === "cpa" ? (acimaDoIdeal(i.l.nums?.periods.h, i.l.cpaTarget) ?? 0) : motivos[0] === "mes" ? (i.meta.cpaDiff ?? 0) : motivos[0] === "invest" ? -(i.meta.desvio ?? 0) : 0;
  const problemas = itens
    .map((i) => ({ i, motivos: motivosDaConta(i.l, i.meta, { hora, cal }) }))
    .filter((p) => p.motivos.some((m) => !concluidas[p.i.l.id]?.motivos.includes(m))) // concluída só volta com um motivo novo
    .sort(
      (a, b) =>
        ORDEM_MOTIVO.indexOf(a.motivos[0]) - ORDEM_MOTIVO.indexOf(b.motivos[0]) ||
        gravidade(b) - gravidade(a) ||
        a.i.l.name.localeCompare(b.i.l.name, "pt-BR"),
    );
  const motivosVivos = ORDEM_MOTIVO.map((m) => ({ id: m, n: problemas.filter((p) => p.motivos.includes(m)).length })).filter((m) => m.n > 0);
  const motivoOn = motivosVivos.some((m) => m.id === motivo) ? motivo : ""; // o tipo escolhido pode ter zerado
  const lista = motivoOn ? problemas.filter((p) => p.motivos.includes(motivoOn)) : problemas;
  const feitas = itens.filter((i) => concluidas[i.l.id] && !problemas.some((p) => p.i === i)).sort((a, b) => concluidas[b.l.id].at - concluidas[a.l.id].at);
  const listaAberta = abertos.has("resolver");
  const cobraDe = (ps: typeof problemas): Cobranca => {
    const ms = motivoOn ? [motivoOn] : [...new Set(ps.flatMap((p) => p.motivos))];
    const soMes = new Set(ps.filter((p) => (motivoOn ? motivoOn === "mes" : p.motivos.includes("mes") && !p.motivos.includes("cpa"))).map((p) => p.i.l.id));
    return { itens: ps.map((p) => p.i), per: "h", soMes, cobra: [...new Set(ms.flatMap((m) => MOTIVO[m].cobra))] };
  };

  const textoMotivo = ({ i }: (typeof problemas)[number], m: Motivo): string => {
    if (m === "zero") return "Sem gasto hoje";
    if (m === "cpa") return i.l.nums?.periods.h.results ? `CPA ${fmtCpa(cpaOf(i.l.nums.periods.h))} hoje` : `${real0(i.l.nums?.todaySpend ?? 0)} hoje sem conversa`;
    if (m === "mes") return i.meta.cpaMes === Infinity ? "Mês sem conversa" : `CPA ${fmtCpa(i.meta.cpaMes)} no mês`;
    return `Faltam ${real0((i.meta.idealHoje ?? 0) - (i.meta.gasto ?? 0))} no mês, orçamento ${real0(i.l.dailyBudget ?? 0)}/dia`;
  };

  // ---------- Gestores ----------
  const gestores = [...new Set(itens.map((i) => i.gestor))]
    .map((nome) => {
      const dele = itens.filter((i) => i.gestor === nome);
      return { nome, dele, ruins: dele.filter((i) => i.hoje === "ruim").length / dele.length };
    })
    .sort((a, b) => Number(a.nome === SEM_RESP) - Number(b.nome === SEM_RESP) || b.ruins - a.ruins || a.nome.localeCompare(b.nome, "pt-BR"));

  // Leitura de ofertas mais antiga entre as contas (é a que limita a confiança do bloco).
  const lidoEm = itens.map((i) => i.l.offersAt).filter((x): x is string => !!x).sort()[0] ?? null;
  const janela = itens.map((i) => i.l.offers?.metrics).find((m) => m?.since && m?.until);
  const semLeitura = conta((i) => !i.l.offers);
  const notaOfertas = [
    janela ? `Custo de ${dm(janela.since)} a ${dm(janela.until)} (2 dias fechados).` : null,
    lidoEm
      ? `Lido em ${new Date(lidoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`
      : "Ainda sem leitura das ofertas.",
    lidoEm && semLeitura ? `${nContas(semLeitura)} sem leitura.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  // Número clicável dentro dos quadros
  const num = (s: Selecao, cor = "", apagado = false) => {
    const n = conta(s.filtro);
    if (!n) return <span className="px-2 text-zinc-400 dark:text-zinc-600">0</span>;
    const on = sel?.key === s.key;
    return (
      <button
        onClick={() => abrir(s)}
        aria-pressed={on}
        aria-label={`${s.titulo}: ${nContas(n)}`}
        className={`min-h-9 min-w-9 rounded-lg px-2 text-left underline decoration-zinc-400/50 underline-offset-4 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-white/5 ${
          apagado ? "text-sm" : "text-base font-semibold"
        } ${on ? "bg-blue-600/10 dark:bg-blue-400/15" : ""} ${cor}`}
      >
        {n}
      </button>
    );
  };

  const nome = (i: Item, sub: ReactNode) => {
    const p = prioDe(i.prio);
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Ponto cor={p.color} />
          <span className="sr-only">Prioridade {p.label}.</span>
          <span className="min-w-0 font-semibold break-words">{i.l.name}</span>
        </div>
        <div className="mt-0.5 text-[13px] text-zinc-600 dark:text-zinc-400">{sub}</div>
      </div>
    );
  };
  const botoes = (i: Item, c: Omit<Cobranca, "itens">, extra?: ReactNode) => (
    <div className="flex shrink-0 flex-wrap gap-1.5">
      <Btn onClick={() => setCobrar({ ...c, itens: [i] })}>Cobrar</Btn>
      <Btn onClick={() => setFicha(i.l)}>Ficha</Btn>
      <LinkGerenciador id={i.l.id} nome={i.l.name} />
      {extra}
    </div>
  );

  // ---------- Carteira completa ----------
  // Sempre a carteira inteira (não segue o filtro de prioridade; clicar limpa o filtro pra o painel mostrar todas).
  type Parte = { id: string; label: string; n: number; barra: string; cor?: string; texto: string; sel: Selecao };
  const partesPrio: Parte[] = prios.map((p) => ({
    id: p.id,
    label: p.label,
    n: p.n,
    barra: "bg-zinc-400",
    cor: p.color,
    texto: "",
    sel: { key: `cart:prio:${p.id}`, titulo: `Carteira: ${p.label}`, filtro: (i) => i.prio === p.id, per: "h", foco: "h" },
  }));
  const partesCpa: Parte[] = CLASSES.map((c) => {
    const filtro = (i: Item) => (i.hoje ?? "sem") === c.id;
    return {
      id: c.id,
      label: c.label,
      n: todos.filter(filtro).length,
      barra: BARRA[c.id],
      texto: c.id === "sem" ? APAGADO : COR[c.id],
      sel: { key: `cart:cpa:${c.id}`, titulo: `Carteira: CPA hoje, ${c.label.toLowerCase()}`, filtro, per: "h", cobra: ["cpa"], foco: "h" },
    };
  });
  const distribuicao = (titulo: string, partes: Parte[]) => (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold">{titulo}</h3>
      <div className="mb-2 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {partes.map((p) => (p.n ? <span key={p.id} className={p.barra} style={{ flex: p.n, ...(p.cor ? { backgroundColor: p.cor } : {}) }} /> : null))}
      </div>
      <div className="-mx-2 flex flex-wrap gap-x-2 gap-y-1">
        {partes.map((p) => (
          <button
            key={p.id}
            disabled={!p.n}
            onClick={() => {
              setPrioFiltro("");
              abrir(p.sel);
            }}
            aria-pressed={sel?.key === p.sel.key}
            className={`rounded-lg px-2 py-1 text-left tabular-nums enabled:hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:enabled:hover:bg-white/5 ${sel?.key === p.sel.key ? "bg-blue-600/10 dark:bg-blue-400/15" : ""}`}
          >
            <span className="flex items-center gap-1.5 text-[13px] text-zinc-600 dark:text-zinc-400">
              {p.cor ? <Ponto cor={p.cor} /> : null}
              {p.label}
            </span>
            <span className={`text-xl font-bold ${p.texto}`}>{pctDe(p.n, todos.length)}%</span>
            <span className="ml-1.5 text-[13px] text-zinc-600 dark:text-zinc-400">{nContas(p.n)}</span>
          </button>
        ))}
      </div>
    </div>
  );

  // ---------- Mês ----------
  const mesNome = new Date(`${cal.monthStart}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
  const avaliadas = todos.filter((i) => i.geral);
  // Resumo do mês no mesmo formato da "Carteira completa" da aba Hoje. "Sem avaliação" só aparece se houver alguma.
  const desvioInv = (i: Item) => Math.abs(i.meta.desvio ?? 0);
  const partesMes = (
    grupo: string,
    titulo: string,
    ordem: (i: Item) => number,
    foco: Foco | undefined,
    valor: (i: Item) => string | null,
    linhas: Array<{ id: string; label: string; barra: string; texto: string; cobra?: Metrica[] }>,
  ): Parte[] =>
    [...linhas, { id: "sem", label: "Sem avaliação", barra: BARRA.sem, texto: APAGADO, cobra: undefined }]
      .map((p) => {
        const filtro = (i: Item) => (valor(i) ?? "sem") === p.id;
        return {
          id: p.id,
          label: p.label,
          n: todos.filter(filtro).length,
          barra: p.barra,
          texto: p.texto,
          sel: { key: `meta:${grupo}:${p.id}`, titulo: `${titulo}: ${p.label.toLowerCase()}`, filtro, per: "m" as Per, cobra: p.cobra, foco, ordem: p.id === "falta_invest" ? desvioInv : ordem },
        };
      })
      .filter((p) => p.id !== "sem" || p.n > 0);
  const partesMesCpa = partesMes("cpa", "CPA do mês", (i) => i.meta.cpaDiff ?? 0, "mcpa", (i) => i.meta.cpa, [
    { id: "bom", label: "Na meta", barra: BARRA.bom, texto: VERDE, cobra: ["cpa"] },
    { id: "toleravel", label: "Tolerável", barra: BARRA.toleravel, texto: AMAR, cobra: ["cpa"] },
    { id: "ruim", label: "Fora da meta", barra: BARRA.ruim, texto: VERM, cobra: ["cpa"] },
  ]);
  const partesMesInv = partesMes("inv", "Investimento do mês", desvioInv, "minv", (i) => i.meta.invest, [
    { id: "ok", label: "Na meta", barra: BARRA.bom, texto: VERDE },
    { id: "above", label: "Acima", barra: BARRA.toleravel, texto: AMAR, cobra: ["acima"] },
    { id: "below", label: "Abaixo", barra: BARRA.ruim, texto: VERM, cobra: ["invest"] },
  ]);
  const partesMesDuas = partesMes("duas", "As duas metas", (i) => i.meta.cpaDiff ?? 0, undefined, (i) => i.geral, [
    { id: "na_meta", label: "Na meta", barra: BARRA.bom, texto: VERDE },
    { id: "falta_cpa", label: "Só CPA fora", barra: BARRA.toleravel, texto: AMAR, cobra: ["cpa"] },
    { id: "falta_invest", label: "Só investimento fora", barra: "bg-orange-500", texto: "text-orange-600 dark:text-orange-400", cobra: ["invest"] },
    { id: "fora_duas", label: "Fora nas duas", barra: BARRA.ruim, texto: VERM, cobra: ["cpa", "invest"] },
  ]);
  // Com um número do mês selecionado, as listas de baixo mostram só as contas dele (as mesmas do painel).
  const doMes = aba === "mes" && sel ? itens.filter(sel.filtro) : itens;
  const cpaFora = doMes.filter((i) => i.meta.cpa === "ruim").sort((a, b) => (b.meta.cpaDiff ?? 0) - (a.meta.cpaDiff ?? 0));
  // Pior primeiro, como na aba Hoje: menor parte de contas com CPA na meta (dentro + tolerável).
  const gestoresMes = gestores
    .map((g) => ({ ...g, naMeta: g.dele.filter((i) => i.meta.cpa === "bom" || i.meta.cpa === "toleravel").length / g.dele.length, cpaRuim: g.dele.filter((i) => i.meta.cpa === "ruim").length / g.dele.length }))
    .sort((a, b) => Number(a.nome === SEM_RESP) - Number(b.nome === SEM_RESP) || a.naMeta - b.naMeta || b.cpaRuim - a.cpaRuim || a.nome.localeCompare(b.nome, "pt-BR"));
  const invDif = (i: Item) => (i.meta.gasto ?? 0) - (i.meta.idealHoje ?? 0);
  const invFora = doMes
    .filter((i) => i.meta.invest === "below" || i.meta.invest === "above")
    .filter((i) => !invFiltro || i.meta.invest === invFiltro)
    .sort((a, b) => Math.abs(invDif(b)) - Math.abs(invDif(a)));

  const cpaMesTxt = (i: Item) => (
    <div className="shrink-0 text-right tabular-nums">
      <div className={`font-bold ${i.meta.cpa ? COR[i.meta.cpa] : ""}`}>{fmtCpa(i.meta.cpaMes)}</div>
      <div className="text-xs text-zinc-600 dark:text-zinc-400">
        {i.meta.cpaMes === Infinity ? `${real0(i.l.nums?.monthSpend ?? 0)} gastos` : i.l.cpaTarget && i.meta.cpaDiff != null ? `${pct1(i.meta.cpaDiff / i.l.cpaTarget)} acima` : ""}
      </div>
    </div>
  );
  const invMesTxt = (i: Item) => {
    const d = invDif(i);
    return (
      <div className="shrink-0 text-right tabular-nums">
        <div className={`font-bold ${d < 0 ? VERM : AMAR}`}>{d < 0 ? `faltam ${real0(-d)}` : `passou ${real0(d)}`}</div>
        <div className="text-xs text-zinc-600 dark:text-zinc-400">{pct1(Math.abs(i.meta.desvio ?? 0))} {d < 0 ? "abaixo" : "acima"}</div>
      </div>
    );
  };
  // Lista de quem está fora: as 8 maiores diferenças e o "ver mais".
  const listaFora = (k: string, fora: Item[], sub: (i: Item) => ReactNode, valor: (i: Item) => ReactNode, cobra: (i: Item) => Metrica[]) => (
    <>
      <ul>
        {(abertos.has(k) ? fora : fora.slice(0, TOPO)).map((i) => (
          <li key={i.l.id} className="border-t border-zinc-100 py-3 dark:border-white/[0.07]">
            <div className="flex items-start justify-between gap-3">
              {nome(i, sub(i))}
              {valor(i)}
            </div>
            <div className="mt-2">{botoes(i, { per: "m", cobra: cobra(i) })}</div>
          </li>
        ))}
      </ul>
      {fora.length === 0 ? <p className="border-t border-zinc-100 py-4 text-sm text-zinc-600 dark:border-white/[0.07] dark:text-zinc-400">Nenhuma conta fora da meta.</p> : null}
      {fora.length > TOPO ? (
        <button onClick={() => expandir(k)} aria-expanded={abertos.has(k)} className={verMais}>
          {abertos.has(k) ? "Mostrar menos" : `Ver mais ${fora.length - TOPO}`}
        </button>
      ) : null}
    </>
  );
  // Quem está dentro da meta: uma linha apagada que abre só os nomes e valores.
  const recolhida = (k: string, rotulo: string, dentro: Item[], valor: (i: Item) => ReactNode) =>
    dentro.length === 0 ? null : (
      <div key={k} className="border-t border-zinc-100 text-sm text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
        <button onClick={() => expandir(k)} aria-expanded={abertos.has(k)} className="flex min-h-10 w-full items-center justify-between gap-3 text-left hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:text-white">
          <span>{rotulo}: {nContas(dentro.length)}</span>
          <span className="underline underline-offset-4">{abertos.has(k) ? "Esconder" : "Mostrar"}</span>
        </button>
        {abertos.has(k) ? (
          <ul className="pb-2">
            {dentro.map((i) => (
              <li key={i.l.id} className="flex justify-between gap-3 py-1 tabular-nums">
                <span className="min-w-0 break-words">{i.l.name}</span>
                <span className="shrink-0">{valor(i)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );

  const foco = sel?.foco;
  // Um número do card do painel: o escolhido ganha destaque.
  const celula = (id: string, rotulo: string, valor: ReactNode, larga: boolean | 3 = false) => (
    <div key={id} className={`min-w-0 rounded-lg px-2 py-1 ${larga === 3 ? "col-span-3" : larga ? "col-span-2" : ""} ${foco === id ? "bg-blue-600/10 font-bold dark:bg-blue-400/15" : ""}`}>
      <dt className="text-xs font-normal text-zinc-500 dark:text-zinc-400">{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
  const ordem = sel?.ordem;
  const noPainel = sel ? itens.filter(sel.filtro).sort((a, b) => (ordem ? ordem(b) - ordem(a) : 0)) : [];

  const th = "py-2 pr-2 text-left text-xs font-medium text-zinc-500 dark:text-zinc-400";
  const td = "border-t border-zinc-100 py-2 pr-2 align-middle dark:border-white/[0.07]";

  return (
    <div className={`flex flex-col gap-4 ${sel || ficha ? "xl:pr-[26rem]" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmentos rotulo="O que ver" grande opcoes={[{ id: "hoje", label: "Hoje" }, { id: "mes", label: "Mês" }]} valor={aba} onChange={setAba} />
        <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
          Prioridade
          <select value={prioFiltro} onChange={(e) => setPrioFiltro(e.target.value)} className={campo}>
            <option value="">Todas ({todos.length})</option>
            {prios.map((p) => (
              <option key={p.id} value={p.id}>{p.label} ({p.n})</option>
            ))}
          </select>
        </label>
      </div>

      {aba === "hoje" ? (
        <>
          <Bloco titulo={<>Carteira completa <span className="ml-1 text-sm font-normal text-zinc-500 dark:text-zinc-400">{nContas(todos.length)}</span></>}>
            <div className="grid gap-x-10 gap-y-5 pb-1 [grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))]">
              {distribuicao("Prioridade", partesPrio)}
              {distribuicao("CPA hoje", partesCpa)}
            </div>
          </Bloco>

          <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,27rem),1fr))]">
            <Bloco
              titulo={<>Resolver agora <span className="ml-1 text-sm font-normal text-zinc-500 dark:text-zinc-400">{nContas(problemas.length)}</span></>}
              nota={`Só as bem críticas: sem gasto hoje, CPA de hoje no dobro do ideal ou mais, CPA do mês ${Math.round((CRITICO_MES - 1) * 100)}% ou mais acima com hoje também ruim, ou ${Math.round(CRITICO_INVEST * 100)}% ou mais atrás da verba do mês com orçamento baixo.`}
            >
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {motivosVivos.length > 1 ? (
                  <div role="group" aria-label="Filtrar por motivo" className="flex flex-wrap gap-1.5">
                    {[{ id: "" as const, n: problemas.length }, ...motivosVivos].map((m) => (
                      <button
                        key={m.id || "todos"}
                        onClick={() => setMotivo(m.id)}
                        aria-pressed={motivoOn === m.id}
                        className={`h-8 rounded-lg border px-2.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-blue-500 ${
                          motivoOn === m.id
                            ? "border-blue-600 bg-blue-600 text-white dark:border-blue-100 dark:bg-blue-100 dark:text-[#0B1A33]"
                            : "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-300 dark:hover:bg-white/5"
                        }`}
                      >
                        {m.id ? MOTIVO[m.id].label : "Todos"} <b className="tabular-nums">{m.n}</b>
                      </button>
                    ))}
                  </div>
                ) : null}
                {lista.length > 1 ? (
                  <span className="ml-auto">
                    <Btn onClick={() => setCobrar(cobraDe(lista))}>Cobrar {lista.length === problemas.length ? "todas" : `as ${lista.length}`}</Btn>
                  </span>
                ) : null}
              </div>
              <ul>
                {(listaAberta ? lista : lista.slice(0, TOPO_HOJE)).map((p) => {
                  const { i } = p;
                  const principal = motivoOn || p.motivos[0];
                  const outros = p.motivos.filter((m) => m !== principal).map((m) => textoMotivo(p, m));
                  const horas = (avisos[i.l.id] ?? []).map((t) => hhmm(Date.parse(t)));
                  const grave = principal !== "invest";
                  return (
                    <li key={i.l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-100 py-3 dark:border-white/[0.07]">
                      <div className="min-w-[13rem] flex-1">
                        <div className={`mb-1 text-[15px] font-bold tabular-nums ${grave ? VERM : AMAR}`}>{textoMotivo(p, principal)}</div>
                        {nome(
                          i,
                          <>
                            {i.gestor}
                            {(principal === "cpa" || principal === "mes") && i.l.cpaTarget != null ? `, ideal ${fmtBRL(i.l.cpaTarget)}` : ""}
                            {outros.length ? <span className="block">Também: {outros.join("; ")}</span> : null}
                            {horas.length ? <span className="block">CPA alto na auditoria das {horas.join(" e ")}</span> : null}
                          </>,
                        )}
                      </div>
                      {botoes(
                        i,
                        cobraDe([p]),
                        <button
                          onClick={() => mudarConcluida(i.l.id, { motivos: p.motivos, at: Date.now() })}
                          aria-label={`Concluir ${i.l.name}`}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-600/50 px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-500/10 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-emerald-400/40 dark:text-emerald-300"
                        >
                          <span aria-hidden="true">✓</span> Concluir
                        </button>,
                      )}
                    </li>
                  );
                })}
              </ul>
              {lista.length === 0 ? (
                <p className="border-t border-zinc-100 py-6 text-sm text-zinc-600 dark:border-white/[0.07] dark:text-zinc-400">{feitas.length ? "Tudo resolvido por agora." : "Nenhuma conta crítica agora."}</p>
              ) : null}
              {lista.length > TOPO_HOJE ? (
                <button onClick={() => expandir("resolver")} aria-expanded={listaAberta} className={verMais}>
                  {listaAberta ? "Mostrar menos" : `Ver mais ${lista.length - TOPO_HOJE}`}
                </button>
              ) : null}
              {erroConcluir ? <p role="alert" className={`border-t border-zinc-100 py-2 text-sm dark:border-white/[0.07] ${VERM}`}>{erroConcluir}</p> : null}
              {feitas.length ? (
                <div className="border-t border-zinc-100 text-sm text-zinc-600 dark:border-white/[0.07] dark:text-zinc-400">
                  <button onClick={() => expandir("feitas")} aria-expanded={abertos.has("feitas")} className="flex min-h-10 w-full items-center justify-between gap-3 text-left hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:text-white">
                    <span>Concluídas hoje: {nContas(feitas.length)}</span>
                    <span className="underline underline-offset-4">{abertos.has("feitas") ? "Esconder" : "Mostrar"}</span>
                  </button>
                  {abertos.has("feitas") ? (
                    <ul className="pb-2">
                      {feitas.map((i) => (
                        <li key={i.l.id} className="flex items-center justify-between gap-3 py-1">
                          <span className="min-w-0 break-words">{i.l.name}, às {hhmm(concluidas[i.l.id].at)}</span>
                          <Btn small onClick={() => mudarConcluida(i.l.id, null)}>Desfazer</Btn>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </Bloco>

            <div className="flex min-w-0 flex-col gap-4">
            <Bloco titulo="Ofertas" nota={notaOfertas}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[23rem] text-sm tabular-nums">
                  <thead>
                    <tr>
                      {["Oferta", "Tem", "Pausada", "Não tem", "Está cara"].map((c, k) => (
                        <th key={c} scope="col" className={`${th} ${k ? "pl-2" : ""}`}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {COLS.map((c) => {
                      const s = (k: string, titulo: string, f: (o: OfertaDaConta) => boolean): Selecao => ({
                        key: `of:${c.id}:${k}`,
                        titulo: `${c.label}: ${titulo}`,
                        filtro: (i) => f(i.ofertas[c.id]),
                        per: "h",
                        foco: c.id,
                        ordem: (i) => acimaDoIdeal(i.ofertas[c.id].metric, i.l.cpaTarget) ?? -1e9,
                        ...(k === "pausada" || k === "sem" ? { cobra: ["oferta"], col: c.id } : k === "cara" ? { cobra: ["cpa"], custoDe: c.id } : {}),
                      });
                      return (
                        <tr key={c.id}>
                          <th scope="row" className={`${td} text-left text-[15px] font-semibold`}>{c.label}</th>
                          <td className={td}>{num(s("ativa", "ativa", (o) => o.situacao === "ativa"), APAGADO, true)}</td>
                          <td className={td}>{num(s("pausada", "pausada", (o) => o.situacao === "pausada"), AMAR)}</td>
                          <td className={td}>{num(s("sem", "não tem", (o) => o.situacao === "sem"), AMAR)}</td>
                          <td className={td}>{num(s("cara", "está cara", (o) => o.cara), VERM)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Bloco>

          <Bloco titulo="Gestores" nota="Sem avaliação: ainda não dá pra julgar o CPA de hoje. Clique no número pra ver o motivo.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] text-sm tabular-nums">
                <thead>
                  <tr>
                    <th scope="col" rowSpan={2} className={`${th} w-[46%] align-bottom`}>Gestor e prioridade das contas</th>
                    <th scope="colgroup" colSpan={4} className="border-l border-zinc-200 pt-1 pl-3 text-left text-sm font-semibold dark:border-white/10">CPA hoje</th>
                  </tr>
                  <tr>
                    {CLASSES.map((c, k) => (
                        <th key={c.id} scope="col" className={`${th} ${k ? "pl-2" : "border-l border-zinc-200 pl-3 dark:border-white/10"}`}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {gestores.map((g) => (
                    <tr key={g.nome}>
                      <th scope="row" className={`${td} pr-4 text-left font-normal`}>
                        <span className="mb-1.5 flex items-baseline justify-between gap-2">
                          <span className="text-[15px] font-semibold">{g.nome}</span>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">{nContas(g.dele.length)}</span>
                        </span>
                        <div className="mb-1 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                          {prios.map((p) => {
                            const n = g.dele.filter((i) => i.prio === p.id).length;
                            return n ? <span key={p.id} className="bg-zinc-400" style={{ flex: n, ...(p.color ? { backgroundColor: p.color } : {}) }} /> : null;
                          })}
                        </div>
                        <div className="flex flex-wrap gap-x-3 text-xs">
                          {prios.map((p) => {
                            const n = g.dele.filter((i) => i.prio === p.id).length;
                            const key = `g:${g.nome}:prio:${p.id}`;
                            return n ? (
                              <button
                                key={p.id}
                                onClick={() => abrir({ key, titulo: `${g.nome}: ${p.label}`, filtro: (i) => i.gestor === g.nome && i.prio === p.id, per: "h" })}
                                aria-pressed={sel?.key === key}
                                className="min-h-6 whitespace-nowrap text-zinc-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-zinc-300"
                              >
                                {p.label} <b>{pctDe(n, g.dele.length)}%</b> ({String(n).padStart(2, "0")})
                              </button>
                            ) : null;
                          })}
                        </div>
                      </th>
                      {CLASSES.map((c, k) => (
                          <td key={c.id} className={`${td} ${k ? "" : "border-l border-l-zinc-200 pl-1 dark:border-l-white/10"}`}>
                            {num(
                              {
                                key: `g:${g.nome}:hoje:${c.id}`,
                                titulo: `${g.nome}: CPA hoje, ${c.label.toLowerCase()}`,
                                filtro: (i) => i.gestor === g.nome && (i.hoje ?? "sem") === c.id,
                                per: "h",
                                cobra: ["cpa"],
                                foco: "h",
                                ordem: (i) => acimaDoIdeal(i.l.nums?.periods.h, i.l.cpaTarget) ?? -1e9,
                              },
                              c.id === "sem" ? APAGADO : COR[c.id],
                              c.id === "sem",
                            )}
                          </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Bloco>
            </div>
          </div>
        </>
      ) : (
        <>
          <Bloco titulo={<>Meta de {mesNome} <span className="ml-1 text-sm font-normal text-zinc-500 dark:text-zinc-400">{nContas(todos.length)}</span></>} extra={<span className="text-sm text-zinc-600 dark:text-zinc-400">dia {cal.day} de {cal.daysInMonth}</span>}>
            {avaliadas.length === 0 ? (
              <p className="pb-2 text-sm text-zinc-600 dark:text-zinc-400">{cal.day === 1 ? "A meta de investimento começa a contar no dia 02." : "Nenhuma conta com verba, CPA ideal e gasto no mês."}</p>
            ) : (
              <div className="grid gap-x-10 gap-y-5 pb-1 [grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
                {distribuicao("CPA do mês", partesMesCpa)}
                {distribuicao("Investimento do mês", partesMesInv)}
                {distribuicao("As duas metas", partesMesDuas)}
              </div>
            )}
          </Bloco>

          <Bloco titulo="Gestores no mês" nota="Total na meta: no CPA, dentro + tolerável; no investimento, dentro + acima. Nas duas metas: a conta está no total das duas. Porcentagem sobre as contas de cada linha.">
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[62rem] text-sm tabular-nums">
                <thead>
                  <tr>
                    <th scope="col" rowSpan={2} className={`${th} align-bottom`}>Gestor</th>
                    {([["Contas na meta de CPA", 4], ["Contas na meta de investimento", 4]] as const).map(([t, n]) => (
                      <th key={t} scope="colgroup" colSpan={n} className="border-l border-zinc-200 pt-1 pl-3 text-left text-sm font-semibold dark:border-white/10">{t}</th>
                    ))}
                    <th scope="col" rowSpan={2} className={`${th} border-l border-zinc-200 pl-3 align-bottom dark:border-white/10`}>Nas duas metas</th>
                  </tr>
                  <tr>
                    {COLS_GESTOR.map((c) => (
                      <th key={c.key} scope="col" className={`${th} ${c.inicio ? "border-l border-zinc-200 pl-3 dark:border-white/10" : "pl-2"}`}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...gestoresMes.map((g) => ({ nome: g.nome, dele: g.dele, todas: false })), { nome: "Carteira completa", dele: itens, todas: true }].map((g) => {
                    const cel = (key: string, titulo: string, f: (i: Item) => boolean, cor: string, foco: Foco | undefined, ordem: (i: Item) => number, cobra?: Metrica[]) => {
                      const n = g.dele.filter(f).length;
                      return (
                        <>
                          {num({ key: `gm:${g.todas ? "*" : g.nome}:${key}`, titulo: `${g.nome}: ${titulo}`, filtro: (i) => (g.todas || i.gestor === g.nome) && f(i), per: "m", cobra, foco, ordem }, cor)}
                          {n ? <span className="text-[13px] text-zinc-500 dark:text-zinc-400">{pctDe(n, g.dele.length)}%</span> : null}
                        </>
                      );
                    };
                    return (
                      <tr key={g.todas ? "*" : g.nome} className={g.todas ? "bg-zinc-100 dark:bg-white/5" : undefined}>
                        <th scope="row" className={`${td} pr-4 text-left font-normal`}>
                          <span className="text-[15px] font-semibold">{g.nome}</span>
                          <span className="block text-xs text-zinc-500 dark:text-zinc-400">{nContas(g.dele.length)}</span>
                        </th>
                        {COLS_GESTOR.map((c) => (
                          <td key={c.key} className={`${td} whitespace-nowrap ${c.inicio ? "border-l border-l-zinc-200 pl-1 dark:border-l-white/10" : ""}`}>
                            {cel(c.key, `${c.foco === "mcpa" ? "CPA" : "investimento"} do mês, ${c.label.toLowerCase()}`, c.f, c.cor, c.foco, c.foco === "mcpa" ? (i) => i.meta.cpaDiff ?? 0 : desvioInv, c.cobra)}
                          </td>
                        ))}
                        <td className={`${td} border-l border-l-zinc-200 pl-1 whitespace-nowrap dark:border-l-white/10`}>{cel("meta", "nas duas metas", (i) => i.geral === "na_meta", VERDE, undefined, (i) => i.meta.cpaDiff ?? 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Bloco>

          {sel ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400">
              <span>Listas abaixo só com <b className="text-zinc-900 dark:text-zinc-100">{sel.titulo}</b> ({nContas(doMes.length)})</span>
              <Btn small onClick={() => setSel(null)}>Ver todas</Btn>
            </div>
          ) : null}

          <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))]">
            <Bloco
              titulo={<>CPA do mês <span className={`ml-1 text-base ${cpaFora.length ? VERM : VERDE}`}>{cpaFora.length} fora</span></>}
              extra={cpaFora.length > 1 ? <Btn onClick={() => setCobrar({ itens: cpaFora, per: "m", cobra: ["cpa"] })}>Cobrar todas</Btn> : null}
              nota="Até o CPA ideal é bom. Até 20% acima é tolerável e conta como dentro da meta. Mais que isso é fora."
            >
              {listaFora("cpa", cpaFora, (i) => `${i.gestor}, ideal ${fmtBRL(i.l.cpaTarget)}`, cpaMesTxt, () => ["cpa"])}
              {recolhida("cpa:tol", "Tolerável", doMes.filter((i) => i.meta.cpa === "toleravel"), (i) => `${fmtCpa(i.meta.cpaMes)}, ideal ${fmtBRL(i.l.cpaTarget)}`)}
              {recolhida("cpa:bom", "Na meta", doMes.filter((i) => i.meta.cpa === "bom"), (i) => `${fmtCpa(i.meta.cpaMes)}, ideal ${fmtBRL(i.l.cpaTarget)}`)}
              {recolhida("cpa:sem", "Sem avaliação", doMes.filter((i) => !i.meta.cpa), (i) => (i.prio === "inauguracao" ? "inauguração" : !i.l.nums ? "sem números" : !i.l.cpaTarget ? "sem CPA ideal" : fmtCpa(i.meta.cpaMes)))}
            </Bloco>
            <Bloco
              titulo={<>Investimento do mês</>}
              extra={
                <Segmentos
                  rotulo="Filtrar investimento"
                  opcoes={[
                    { id: "", label: "Fora" },
                    { id: "below", label: `Abaixo ${doMes.filter((i) => i.meta.invest === "below").length}` },
                    { id: "above", label: `Acima ${doMes.filter((i) => i.meta.invest === "above").length}` },
                  ]}
                  valor={invFiltro}
                  onChange={setInvFiltro}
                />
              }
              nota="Gasto até ontem contra o ideal até hoje, com 2% de folga (regra da Speed)."
            >
              {listaFora("inv", invFora, (i) => `${i.gestor}, ${real0(i.meta.gasto ?? 0)} de ${real0(i.meta.idealHoje ?? 0)}`, invMesTxt, (i) => [i.meta.invest === "below" ? "invest" : "acima"])}
              {recolhida("inv:ok", "Na meta", doMes.filter((i) => i.meta.invest === "ok"), (i) => `${real0(i.meta.gasto ?? 0)} de ${real0(i.meta.idealHoje ?? 0)}`)}
              {recolhida("inv:sem", "Sem avaliação", doMes.filter((i) => !i.meta.invest), (i) => (i.prio === "inauguracao" ? "inauguração" : !i.l.nums ? "sem números" : !i.l.monthly ? "sem verba cadastrada" : "começa no dia 02"))}
            </Bloco>
          </div>
        </>
      )}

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
              <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{nContas(noPainel.length)}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {noPainel.length > 1 ? <Btn onClick={() => setCobrar({ itens: noPainel, per: sel.per, cobra: sel.cobra, col: sel.col, custoDe: sel.custoDe })}>Cobrar todos</Btn> : null}
              <button onClick={() => setSel(null)} aria-label="Fechar" className="h-9 w-9 rounded-lg text-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5">✕</button>
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto pb-6">
            {noPainel.map((i) => (
              <li key={i.l.id} className="border-b border-zinc-100 px-5 py-4 dark:border-white/[0.07]">
                {nome(i, `${prioDe(i.prio).label}, ${i.gestor}, ${i.l.cpaTarget != null ? `ideal ${fmtBRL(i.l.cpaTarget)}` : "sem CPA ideal"}`)}
                <dl className="-mx-2 mt-3 grid grid-cols-3 gap-y-1 text-sm tabular-nums">
                  {aba === "mes" ? (
                    <>
                      {foco === "minv" ? null : celula("mcpa", "CPA do mês", <><CpaTxt l={i.l} s={i.l.nums?.month} />{i.l.cpaTarget != null ? <span className={`font-normal ${APAGADO}`}>, ideal {fmtBRL(i.l.cpaTarget)}</span> : null}</>, 3)}
                      {foco === "mcpa" ? null : (
                        <>
                          {celula("minv", "Investido no mês até ontem", i.meta.gasto != null && i.meta.idealHoje != null ? <><span className={i.meta.invest === "below" ? VERM : i.meta.invest === "above" ? AMAR : i.meta.invest ? VERDE : ""}>{real0(i.meta.gasto)}</span><span className={`font-normal ${APAGADO}`}>, ideal {real0(i.meta.idealHoje)}{i.meta.invest === "below" || i.meta.invest === "above" ? ` (${invDif(i) < 0 ? "faltam" : "passou"} ${real0(Math.abs(invDif(i)))})` : ""}</span></> : <span className={APAGADO}>sem verba cadastrada</span>, 3)}
                          {celula("orc", "Orçamento", <span className={i.baixo ? VERM : ""}>{i.l.dailyBudget != null ? `${real0(i.l.dailyBudget)}/dia` : "—"}</span>, 3)}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {celula("h", "CPA hoje", i.hoje ? <CpaTxt l={i.l} s={i.l.nums?.periods.h} /> : <span className={APAGADO}>{semAvaliacao(i)}</span>)}
                      {celula("mcpa", "CPA do mês", <CpaTxt l={i.l} s={i.l.nums?.month} />, true)}
                      {COLS.map((c) => celula(c.id, c.label, <OfertaTxt o={i.ofertas[c.id]} />))}
                      {celula("ritmo", "Ritmo do mês", ritmoTxt(i.gap), true)}
                      {celula("inv", "Investido hoje", i.l.nums ? fmtBRL(i.l.nums.todaySpend) : "—")}
                      {celula("orc", "Orçamento", <span className={i.baixo ? VERM : ""}>{i.l.dailyBudget != null ? `${real0(i.l.dailyBudget)}/dia` : "—"}</span>, true)}
                    </>
                  )}
                </dl>
                <div className="mt-3">{botoes(i, { per: sel.per, cobra: sel.cobra, col: sel.col, custoDe: sel.custoDe })}</div>
              </li>
            ))}
            {noPainel.length === 0 ? <li className="px-5 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">Nenhuma conta nessa situação agora.</li> : null}
          </ul>
        </aside>
      ) : null}

      {ficha ? <FichaLateral l={ficha} onClose={() => setFicha(null)} onSaved={onSalvo} /> : null}
      {cobrar ? (
        <AvisarGestores
          linhas={cobrar.itens.map(({ l, ofertas }) => {
            const mes = !!cobrar.soMes?.has(l.id);
            const s = cobrar.custoDe ? ofertas[cobrar.custoDe].metric : somaDe(l, mes ? "m" : cobrar.per);
            return { l, quando: mes ? "no mês" : undefined, cpa: s ? cpaOf(s) : null, spend: s?.spend ?? null, leads: s?.results ?? null };
          })}
          periodLabel={cobrar.custoDe ? `oferta ${COLS.find((c) => c.id === cobrar.custoDe)?.label}, 2 dias fechados` : cobrar.soMes?.size ? (cobrar.soMes.size === cobrar.itens.length ? "este mês" : "hoje e mês") : cobrar.per === "m" ? "este mês" : "hoje"}
          dataAt={dataAt}
          metricasIniciais={cobrar.cobra}
          semGasto={cobrar.cobra?.includes("zero") ? { ids: cobrar.itens.filter(({ l }) => l.nums && l.nums.todaySpend <= 0).map(({ l }) => l.id), quando: "hoje" } : undefined}
          ofertasFaltando={Object.fromEntries(
            cobrar.itens.map(({ l, ofertas }) => [
              l.id,
              COLS.filter((c) => (!cobrar.col || cobrar.col === c.id) && ofertaFalta(ofertas[c.id])).map((c): OfertaKind => (c.id === "geral" && l.priority === "inauguracao" ? "inauguracao" : c.id)),
            ]),
          )}
          onClose={() => setCobrar(null)}
        />
      ) : null}
    </div>
  );
}
