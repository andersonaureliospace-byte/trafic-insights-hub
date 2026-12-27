"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { usePriorityOptions } from "@/lib/priority-context";
import { calendarSP, cpaOf, ritmoOf, type Sum } from "@/lib/estrategia/calc";
import {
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

// Dez/2026: Início do estrategista, em duas abas.
//   Hoje: o que resolver agora (conta, motivo e botão de cobrar), ofertas e gestores.
//   Mês:  metas de CPA e investimento. Quem está fora aparece primeiro; quem está na meta fica recolhido no fim.
// Clicar num número abre as contas dele no painel da direita. A lista completa de contas fica no Acompanhamento.

const COLS: Array<{ id: ColunaOferta; label: string }> = [
  { id: "geral", label: "Geral" },
  { id: "promo", label: "Promo" },
  { id: "exame", label: "Exame" },
];
const SEM_RESP = "Sem responsável";
const ORDEM_PRIO = ["inauguracao", "critica", "alta", "__none", "media", "baixa"];
const TOPO = 8; // contas mostradas antes do "ver mais"

const VERM = "text-red-600 dark:text-red-400";
const AMAR = "text-amber-600 dark:text-amber-400";
const VERDE = "text-emerald-600 dark:text-emerald-400";
const APAGADO = "text-zinc-500 dark:text-zinc-400";
const COR: Record<ClasseCpa, string> = { bom: VERDE, toleravel: AMAR, ruim: VERM };

const MOTIVO: Record<Motivo, { label: string; cobra: Metrica }> = {
  zero: { label: "Sem gasto", cobra: "zero" },
  cpa: { label: "CPA ruim", cobra: "cpa" },
  oferta: { label: "Oferta parada", cobra: "oferta" },
  orcamento: { label: "Orçamento baixo", cobra: "diario" },
};
const CLASSES: Array<{ id: ClasseCpa | "sem"; label: string }> = [
  { id: "bom", label: "Boa" },
  { id: "toleravel", label: "Tolerável" },
  { id: "ruim", label: "Ruim" },
  { id: "sem", label: "Sem CPA" }, // sem gasto, sem conversa ainda, sem ideal ou inauguração
];

type Aba = "hoje" | "mes";
type Per = "h" | "o" | "u3" | "custom" | "m";
const PERIODOS: Array<{ id: Per; label: string }> = [
  { id: "h", label: "Hoje" },
  { id: "o", label: "Ontem" },
  { id: "u3", label: "3 dias" },
  { id: "custom", label: "Datas" },
];

interface Item {
  l: Linha;
  gestor: string;
  prio: string;
  ofertas: Record<ColunaOferta, OfertaDaConta>;
  gap: number | null; // positivo = atrasada
  baixo: boolean; // orçamento diário baixo
  hoje: ClasseCpa | null;
  ontem: ClasseCpa | null;
  meta: MetaDoMes;
  geral: MetaGeral | null;
}
type Foco = "h" | "o" | "mcpa" | "minv" | ColunaOferta;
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
const addD = (ymd: string, k: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10);
};

function ritmoTxt(gap: number | null): string {
  if (gap == null) return "sem verba";
  if (Math.abs(gap) < 10) return "em dia";
  return `${real0(Math.abs(gap))} ${gap > 0 ? "atrasada" : "adiantada"}`;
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
  const [per, setPer] = useState<Per>("h");
  const [motivo, setMotivo] = useState<Motivo | "">("");
  const [prioFiltro, setPrioFiltro] = useState("");
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set()); // listas expandidas
  const [invFiltro, setInvFiltro] = useState<"" | "below" | "above">("");
  const [sel, setSel] = useState<Selecao | null>(null);
  const [ficha, setFicha] = useState<Linha | null>(null);
  const [cobrar, setCobrar] = useState<Cobranca | null>(null);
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
  const minDia = addD(cal.today, -(Math.min(62, Math.max(41, cal.day + 31)) - 1)); // o que a busca da carteira traz
  const [de, setDe] = useState(() => addD(cal.today, -7));
  const [ate, setAte] = useState(() => addD(cal.today, -1));
  const [ini, fim] = de <= ate ? [de, ate] : [ate, de];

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

  const somaDe = (l: Linha, p: Per): Sum | null => {
    if (p !== "custom") return l.nums?.periods[p] ?? null;
    if (!l.daily) return null;
    return l.daily.filter((x) => x.date >= ini && x.date <= fim).reduce<Sum>((a, x) => ({ spend: a.spend + x.spend, results: a.results + x.results }), { spend: 0, results: 0 });
  };
  const quando = (p: Per) => (p === "h" ? "hoje" : p === "o" ? "ontem" : p === "u3" ? "nos últimos 3 dias" : p === "m" ? "no mês" : `de ${dm(ini)} a ${dm(fim)}`);
  const rotuloPer = (p: Per) => (p === "u3" ? "últimos 3 dias" : p === "m" ? "este mês" : quando(p));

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
            ontem: cpaDaConta(l, l.nums?.periods.o),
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
  const problemas = itens
    .map((i) => {
      const s = somaDe(i.l, per);
      return { i, s, motivos: motivosDaConta(i.l, s, { hoje: per === "h", hora, ofertas: COLS.map((c) => i.ofertas[c.id]), cal }) };
    })
    .filter((p) => p.motivos.length > 0)
    .sort(
      (a, b) =>
        ORDEM_MOTIVO.indexOf(a.motivos[0]) - ORDEM_MOTIVO.indexOf(b.motivos[0]) ||
        (acimaDoIdeal(b.s, b.i.l.cpaTarget) ?? -1e9) - (acimaDoIdeal(a.s, a.i.l.cpaTarget) ?? -1e9) ||
        a.i.l.name.localeCompare(b.i.l.name, "pt-BR"),
    );
  const motivosVivos = ORDEM_MOTIVO.map((m) => ({ id: m, n: problemas.filter((p) => p.motivos.includes(m)).length })).filter((m) => m.n > 0);
  const motivoOn = motivosVivos.some((m) => m.id === motivo) ? motivo : ""; // o tipo escolhido pode ter zerado
  const lista = motivoOn ? problemas.filter((p) => p.motivos.includes(motivoOn)) : problemas;
  const listaAberta = abertos.has("resolver");
  const cobraDe = (ps: typeof problemas): Metrica[] => (motivoOn ? [MOTIVO[motivoOn].cobra] : [...new Set(ps.flatMap((p) => p.motivos.map((m) => MOTIVO[m].cobra)))]);
  const semDiario = per === "custom" && itens.length > 0 && itens.every((i) => !i.l.daily);

  const textoMotivo = (p: (typeof problemas)[number], m: Motivo): string => {
    if (m === "zero") return per === "h" ? "Sem gasto hoje" : "Sem gasto";
    if (m === "cpa") {
      const c = cpaOf(p.s);
      return c === Infinity ? `${real0(p.s?.spend ?? 0)} sem conversa` : `CPA ${fmtBRL(c)}`;
    }
    if (m === "oferta") {
      const pausadas = COLS.filter((c) => p.i.ofertas[c.id].situacao === "pausada").map((c) => c.label);
      const sem = COLS.filter((c) => p.i.ofertas[c.id].situacao === "sem").map((c) => c.label);
      return [pausadas.length ? `${pausadas.join(" e ")} ${pausadas.length > 1 ? "pausadas" : "pausada"}` : "", sem.length ? `Sem ${sem.join(" e ")}` : ""].filter(Boolean).join(", ");
    }
    return `Orçamento ${real0(p.i.l.dailyBudget ?? 0)}/dia`;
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
    janela ? `Custo de ${dm(janela.since)} a ${dm(janela.until)}; o período escolhido ao lado não muda este quadro.` : null,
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
  const botoes = (i: Item, c: Omit<Cobranca, "itens">) => (
    <div className="flex shrink-0 flex-wrap gap-1.5">
      <Btn onClick={() => setCobrar({ ...c, itens: [i] })}>Cobrar</Btn>
      <Btn onClick={() => setFicha(i.l)}>Ficha</Btn>
      <LinkGerenciador id={i.l.id} nome={i.l.name} />
    </div>
  );

  // ---------- Mês ----------
  const mesNome = new Date(`${cal.monthStart}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
  const avaliadas = itens.filter((i) => i.geral);
  const nGeral = (g: MetaGeral) => avaliadas.filter((i) => i.geral === g).length;
  const cpaFora = itens.filter((i) => i.meta.cpa === "ruim").sort((a, b) => (b.meta.cpaDiff ?? 0) - (a.meta.cpaDiff ?? 0));
  const invDif = (i: Item) => (i.meta.gasto ?? 0) - (i.meta.idealHoje ?? 0);
  const invFora = itens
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
  const celula = (id: string, rotulo: string, valor: ReactNode, larga = false) => (
    <div key={id} className={`min-w-0 rounded-lg px-2 py-1 ${larga ? "col-span-2" : ""} ${foco === id ? "bg-blue-600/10 font-bold dark:bg-blue-400/15" : ""}`}>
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
          <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,27rem),1fr))]">
            <Bloco
              titulo={<>Resolver agora <span className="ml-1 text-sm font-normal text-zinc-500 dark:text-zinc-400">{nContas(problemas.length)}</span></>}
              extra={<Segmentos rotulo="Período" opcoes={PERIODOS} valor={per} onChange={setPer} />}
            >
              {per === "custom" ? (
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex items-center gap-1.5">De <input type="date" value={de} min={minDia} max={cal.today} onChange={(e) => e.target.value && setDe(e.target.value)} className={campo} /></label>
                  <label className="flex items-center gap-1.5">até <input type="date" value={ate} min={minDia} max={cal.today} onChange={(e) => e.target.value && setAte(e.target.value)} className={campo} /></label>
                  {semDiario ? <span className={AMAR}>Clique em Atualizar pra usar datas.</span> : null}
                </div>
              ) : null}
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
                    <Btn onClick={() => setCobrar({ itens: lista.map((p) => p.i), per, cobra: cobraDe(lista) })}>Cobrar {lista.length === problemas.length ? "todas" : `as ${lista.length}`}</Btn>
                  </span>
                ) : null}
              </div>
              <ul>
                {(listaAberta ? lista : lista.slice(0, TOPO)).map((p) => {
                  const { i } = p;
                  const principal = motivoOn || p.motivos[0];
                  const outros = p.motivos.filter((m) => m !== principal).map((m) => textoMotivo(p, m));
                  const horas = per === "h" ? (avisos[i.l.id] ?? []).map((t) => hhmm(Date.parse(t))) : [];
                  const grave = principal === "zero" || principal === "cpa";
                  return (
                    <li key={i.l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-100 py-3 dark:border-white/[0.07]">
                      <div className="min-w-[13rem] flex-1">
                        <div className={`mb-1 text-[15px] font-bold tabular-nums ${grave ? VERM : AMAR}`}>{textoMotivo(p, principal)}</div>
                        {nome(
                          i,
                          <>
                            {i.gestor}
                            {principal === "cpa" && i.l.cpaTarget != null ? `, ideal ${fmtBRL(i.l.cpaTarget)}` : ""}
                            {principal === "zero" && per === "h" && i.l.nums ? `, gastou ${real0(i.l.nums.periods.o.spend)} ontem` : ""}
                            {outros.length ? <span className="block">Também: {outros.join("; ")}</span> : null}
                            {horas.length ? <span className="block">CPA alto na auditoria das {horas.join(" e ")}</span> : null}
                          </>,
                        )}
                      </div>
                      {botoes(i, { per, cobra: cobraDe([p]) })}
                    </li>
                  );
                })}
              </ul>
              {lista.length === 0 && !semDiario ? (
                <p className="border-t border-zinc-100 py-6 text-sm text-zinc-600 dark:border-white/[0.07] dark:text-zinc-400">Nenhuma conta pra resolver {quando(per)}.</p>
              ) : null}
              {lista.length > TOPO ? (
                <button onClick={() => expandir("resolver")} aria-expanded={listaAberta} className={verMais}>
                  {listaAberta ? "Mostrar menos" : `Ver mais ${lista.length - TOPO}`}
                </button>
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

          <Bloco titulo="Gestores" nota="Sem CPA: sem gasto, ainda sem conversa, sem CPA ideal ou em inauguração.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[35rem] text-sm tabular-nums">
                <thead>
                  <tr>
                    <th scope="col" rowSpan={2} className={`${th} w-[38%] align-bottom`}>Gestor e prioridade das contas</th>
                    <th scope="colgroup" colSpan={4} className="border-l border-zinc-200 pt-1 pl-3 text-left text-sm font-semibold dark:border-white/10">CPA ontem</th>
                    <th scope="colgroup" colSpan={4} className="border-l border-zinc-200 pt-1 pl-3 text-left text-sm font-semibold dark:border-white/10">CPA hoje</th>
                  </tr>
                  <tr>
                    {(["ontem", "hoje"] as const).flatMap((d) =>
                      CLASSES.map((c, k) => (
                        <th key={d + c.id} scope="col" className={`${th} ${k ? "pl-2" : "border-l border-zinc-200 pl-3 dark:border-white/10"}`}>{c.label}</th>
                      )),
                    )}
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
                                className="min-h-6 text-zinc-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-zinc-300"
                              >
                                {p.label} <b>{pctDe(n, g.dele.length)}%</b>
                              </button>
                            ) : null;
                          })}
                        </div>
                      </th>
                      {(["ontem", "hoje"] as const).flatMap((d) =>
                        CLASSES.map((c, k) => (
                          <td key={d + c.id} className={`${td} ${k ? "" : "border-l border-l-zinc-200 pl-1 dark:border-l-white/10"}`}>
                            {num(
                              {
                                key: `g:${g.nome}:${d}:${c.id}`,
                                titulo: `${g.nome}: CPA ${d}, ${c.label.toLowerCase()}`,
                                filtro: (i) => i.gestor === g.nome && (i[d] ?? "sem") === c.id,
                                per: d === "hoje" ? "h" : "o",
                                cobra: ["cpa"],
                                foco: d === "hoje" ? "h" : "o",
                                ordem: (i) => acimaDoIdeal(i.l.nums?.periods[d === "hoje" ? "h" : "o"], i.l.cpaTarget) ?? -1e9,
                              },
                              c.id === "sem" ? APAGADO : COR[c.id],
                              c.id === "sem",
                            )}
                          </td>
                        )),
                      )}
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
          <Bloco titulo={`Meta de ${mesNome}`} extra={<span className="text-sm text-zinc-600 dark:text-zinc-400">dia {cal.day} de {cal.daysInMonth}</span>}>
            {avaliadas.length === 0 ? (
              <p className="pb-2 text-sm text-zinc-600 dark:text-zinc-400">{cal.day === 1 ? "A meta de investimento começa a contar no dia 02." : "Nenhuma conta com verba, CPA ideal e gasto no mês."}</p>
            ) : (
              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 pb-1">
                <span>
                  <b className="text-2xl tabular-nums">{avaliadas.length - nGeral("na_meta")}</b>{" "}
                  <span className="text-sm text-zinc-600 dark:text-zinc-400">de {avaliadas.length} fora da meta</span>
                </span>
                {([["falta_cpa", "só o CPA", AMAR], ["falta_invest", "só o investimento", AMAR], ["fora_duas", "CPA e investimento", VERM]] as Array<[MetaGeral, string, string]>).map(([id, label, cor]) => (
                  <span key={id} className="text-sm text-zinc-600 dark:text-zinc-400">
                    {num({ key: `meta:${id}`, titulo: `Fora da meta: ${label}`, filtro: (i) => i.geral === id, per: "m", ordem: (i) => i.meta.cpaDiff ?? 0, cobra: id === "falta_cpa" ? ["cpa"] : id === "falta_invest" ? ["invest", "acima"] : ["cpa", "invest", "acima"] }, cor)} {label}
                  </span>
                ))}
                <span className="text-sm text-zinc-500 dark:text-zinc-400">{nGeral("na_meta")} na meta</span>
              </div>
            )}
          </Bloco>

          <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))]">
            <Bloco
              titulo={<>CPA do mês <span className={`ml-1 text-base ${cpaFora.length ? VERM : VERDE}`}>{cpaFora.length} fora</span></>}
              extra={cpaFora.length > 1 ? <Btn onClick={() => setCobrar({ itens: cpaFora, per: "m", cobra: ["cpa"] })}>Cobrar todas</Btn> : null}
              nota="Até o CPA ideal é bom. Até 20% acima é tolerável e conta como dentro da meta. Mais que isso é fora."
            >
              {listaFora("cpa", cpaFora, (i) => `${i.gestor}, ideal ${fmtBRL(i.l.cpaTarget)}`, cpaMesTxt, () => ["cpa"])}
              {recolhida("cpa:tol", "Tolerável", itens.filter((i) => i.meta.cpa === "toleravel"), (i) => `${fmtCpa(i.meta.cpaMes)}, ideal ${fmtBRL(i.l.cpaTarget)}`)}
              {recolhida("cpa:bom", "Na meta", itens.filter((i) => i.meta.cpa === "bom"), (i) => `${fmtCpa(i.meta.cpaMes)}, ideal ${fmtBRL(i.l.cpaTarget)}`)}
              {recolhida("cpa:sem", "Sem avaliação", itens.filter((i) => !i.meta.cpa), (i) => (i.prio === "inauguracao" ? "inauguração" : !i.l.nums ? "sem números" : !i.l.cpaTarget ? "sem CPA ideal" : fmtCpa(i.meta.cpaMes)))}
            </Bloco>
            <Bloco
              titulo={<>Investimento do mês</>}
              extra={
                <Segmentos
                  rotulo="Filtrar investimento"
                  opcoes={[
                    { id: "", label: "Fora" },
                    { id: "below", label: `Abaixo ${conta((i) => i.meta.invest === "below")}` },
                    { id: "above", label: `Acima ${conta((i) => i.meta.invest === "above")}` },
                  ]}
                  valor={invFiltro}
                  onChange={setInvFiltro}
                />
              }
              nota="Gasto até ontem contra o ideal até hoje, com 2% de folga (regra da Speed)."
            >
              {listaFora("inv", invFora, (i) => `${i.gestor}, ${real0(i.meta.gasto ?? 0)} de ${real0(i.meta.idealHoje ?? 0)}`, invMesTxt, (i) => [i.meta.invest === "below" ? "invest" : "acima"])}
              {recolhida("inv:ok", "Na meta", itens.filter((i) => i.meta.invest === "ok"), (i) => `${real0(i.meta.gasto ?? 0)} de ${real0(i.meta.idealHoje ?? 0)}`)}
              {recolhida("inv:sem", "Sem avaliação", itens.filter((i) => !i.meta.invest), (i) => (i.prio === "inauguracao" ? "inauguração" : !i.l.nums ? "sem números" : !i.l.monthly ? "sem verba cadastrada" : "começa no dia 02"))}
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
                  {celula("h", "CPA hoje", <CpaTxt l={i.l} s={i.l.nums?.periods.h} />)}
                  {celula("o", "Ontem", <CpaTxt l={i.l} s={i.l.nums?.periods.o} />)}
                  {celula("u3", "3 dias", <CpaTxt l={i.l} s={i.l.nums?.periods.u3} />)}
                  {COLS.map((c) => celula(c.id, c.label, <OfertaTxt o={i.ofertas[c.id]} />))}
                  {celula("mcpa", "CPA do mês", <CpaTxt l={i.l} s={i.l.nums?.month} />)}
                  {celula("ritmo", "Ritmo do mês", ritmoTxt(i.gap), true)}
                  {celula("inv", "Investido hoje", i.l.nums ? fmtBRL(i.l.nums.todaySpend) : "—")}
                  {celula("orc", "Orçamento", <span className={i.baixo ? VERM : ""}>{i.l.dailyBudget != null ? `${real0(i.l.dailyBudget)}/dia` : "—"}</span>, true)}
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
            const s = cobrar.custoDe ? ofertas[cobrar.custoDe].metric : somaDe(l, cobrar.per);
            return { l, cpa: s ? cpaOf(s) : null, spend: s?.spend ?? null, leads: s?.results ?? null };
          })}
          periodLabel={cobrar.custoDe ? `oferta ${COLS.find((c) => c.id === cobrar.custoDe)?.label}, 2 dias fechados` : rotuloPer(cobrar.per)}
          dataAt={dataAt}
          metricasIniciais={cobrar.cobra}
          semGasto={cobrar.cobra?.includes("zero") ? { ids: cobrar.itens.filter(({ l }) => l.nums && somaDe(l, cobrar.per)?.spend === 0).map(({ l }) => l.id), quando: quando(cobrar.per) } : undefined}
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
