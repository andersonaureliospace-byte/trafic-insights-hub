"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { NovoFeedbackPrint } from "./novo-feedback-print";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { calendarSP } from "@/lib/estrategia/calc";
import type { Linha } from "@/components/estrategia/use-carteira";
import type { ActivityItem } from "@/lib/estrategia/activities";

// Etapa 310 (reformulada em dez/2026 — ver CardsContas): Acompanhamento → Tendências. Antes:
//   ontem (do backup, fixo): investimento, custo por conversa, conversas — e prioridade/sensível embaixo
//   hoje até agora (Meta): investimento diário atual, investido, custo por conversa, conversas
// Ordem: da pior pra melhor pelo CPA de ontem + hoje ÷ CPA ideal (gastou sem conversa = topo).
// Usa a mesma carteira do Acompanhamento: o Atualizar de um atualiza o outro.

const brl = (v: number, d = 2) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d })}`;

// 0 sem gasto · 1 dentro do ideal · 2 acima · 3 = 3x o ideal ou gastou 3x o ideal sem conversa
function nivel(spend: number, res: number, ideal: number | null): 0 | 1 | 2 | 3 {
  if (spend <= 0) return 0;
  if (!ideal) return res > 0 ? 1 : 2;
  if (res === 0) return spend >= ideal * 3 ? 3 : 2;
  const c = spend / res;
  return c >= ideal * 3 ? 3 : c > ideal ? 2 : 1;
}
// Mesmas cores do quadro de Contas: verde no ideal, laranja acima, vermelho muito acima.
const COR_CPA = ["text-zinc-500", "text-emerald-600 dark:text-emerald-400", "text-amber-600 dark:text-amber-400", "text-red-600 dark:text-red-400"];

// Etapa 311: contas marcadas como vistas somem da tela até o próximo reset (00h e 12h de Brasília) ou o botão Resetar.
// Fica no Supabase (user_ui_prefs "cards_vistos"), igual em qualquer navegador.
function periodoAtual(): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}${Number(g("hour")) >= 12 ? "T12" : "T00"}`;
}
async function salvarVistos(periodo: string, ids: string[]) {
  await fetch("/api/estrategia/prefs", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "cards_vistos", value: { periodo, ids } }),
  }).catch(() => {});
}

const cpaTxt = (spend: number, res: number) => (spend <= 0 ? "—" : res === 0 ? "sem conversa" : brl(spend / res));

// Etapa 322: última otimização do gestor (histórico da Meta; o que o Hub faz sozinho não conta)
function Otimizacao({ acts, agora }: { acts: ActivityItem[] | undefined | null; agora: number }) {
  if (acts === undefined) return <span className="text-zinc-400">Otimização: …</span>;
  const last = (acts ?? []).find((a) => a.relevant);
  if (!last) return <span className="font-semibold text-red-600 dark:text-red-300" title="Nenhuma otimização nos últimos 7 dias">Sem otimização há +7 dias</span>;
  const d = new Date(last.time);
  const hoje = new Date(agora).toDateString() === d.toDateString();
  const horas = (agora - d.getTime()) / 3600_000;
  const quando = hoje
    ? `hoje às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
    : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const cls = hoje ? "text-emerald-600 dark:text-emerald-300" : horas < 48 ? "text-amber-600 dark:text-amber-300" : "text-red-600 dark:text-red-300";
  return (
    <span className={`font-semibold ${cls}`} title={`${last.what}${last.object ? ` — ${last.object}` : ""}${last.actor ? ` (${last.actor})` : ""}`}>
      {hoje ? "✓ Otimizada " : "Última otimização "}
      {quando}
    </span>
  );
}

// Dez/2026: aba reformulada pra achar TENDÊNCIA (quem está piorando / melhorando), não mais por prioridade.
// Cada card: Anteontem · Ontem · Hoje · Mês lado a lado, e cada número (CPA, conversas, investido) na mesma linha.
// Tendência = CPA de ontem + hoje comparado com o CPA dos 7 dias anteriores (de 8 a 2 dias atrás). Não usa o mês,
// porque o mês zera no dia 1 e no começo do mês a comparação não diria nada.
//   piorando  = 15% ou mais acima da semana anterior (ou gastou sem conversa)  ·  melhorando = 15% ou mais abaixo  ·  resto = estável
// Ordem: piorando (do maior aumento pro menor) → estável (pior CPA primeiro) → melhorando.
type Tendencia = "piorando" | "estavel" | "melhorando" | "sem";
const LIMIAR = 0.15;
const TEND: Record<Tendencia, { label: string; badge: string; borda: string }> = {
  piorando: { label: "Piorando", badge: "bg-red-500/15 text-red-700 dark:text-red-300", borda: "border-red-500/50 dark:border-red-400/40" },
  estavel: { label: "Estável", badge: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300", borda: "border-zinc-200 dark:border-white/10" },
  melhorando: { label: "Melhorando", badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", borda: "border-emerald-500/40 dark:border-emerald-400/30" },
  sem: { label: "Sem dados", badge: "bg-zinc-500/10 text-zinc-500", borda: "border-zinc-200 dark:border-white/10" },
};
const ORDEM_TEND: Record<Tendencia, number> = { piorando: 0, estavel: 1, melhorando: 2, sem: 3 };
type Sum = { spend: number; results: number };
const somar = (pts: Sum[]): Sum => pts.reduce((a, p) => ({ spend: a.spend + p.spend, results: a.results + p.results }), { spend: 0, results: 0 });
const cpaNum = (s: Sum) => (s.results > 0 ? s.spend / s.results : s.spend > 0 ? Infinity : null);
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

// Dez/2026: a mesma regra de tendência, solta, pra o cartão "Tendências" do topo do Acompanhamento contar sem abrir a aba.
function ref7De(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  const ymd = (k: number) => new Date(Date.UTC(y, m - 1, d - k)).toISOString().slice(0, 10);
  return { de: ymd(8), ate: ymd(2), ontem: ymd(1) };
}
function tendenciaDe(l: Linha, ref: { de: string; ate: string; ontem: string }, today: string): { tend: Tendencia; delta: number | null; rec: Sum; cBase: number | null } {
  const pts = l.daily ?? [];
  const dia = (ymd: string): Sum => pts.find((p) => p.date === ymd) ?? { spend: 0, results: 0 };
  const ideal = l.cpaTarget && l.cpaTarget > 0 ? l.cpaTarget : null;
  const rec = somar([dia(ref.ontem), dia(today)]);
  const cRec = cpaNum(rec);
  const cBase = cpaNum(somar(pts.filter((p) => p.date >= ref.de && p.date <= ref.ate)));
  if (!l.daily) return { tend: "sem", delta: null, rec, cBase };
  if (cRec === Infinity && rec.spend >= (ideal ?? 0)) return { tend: "piorando", delta: Infinity, rec, cBase };
  if (cRec != null && cRec !== Infinity && cBase != null && cBase !== Infinity && cBase > 0) {
    const delta = cRec / cBase - 1;
    return { tend: delta >= LIMIAR ? "piorando" : delta <= -LIMIAR ? "melhorando" : "estavel", delta, rec, cBase };
  }
  return { tend: cRec != null ? "estavel" : "sem", delta: null, rec, cBase };
}
export function contarTendencias(linhas: Linha[]): { piorando: number; estavel: number; melhorando: number; sem: number } {
  const today = calendarSP().today;
  const ref = ref7De(today);
  const n = { piorando: 0, estavel: 0, melhorando: 0, sem: 0 };
  for (const l of linhas) n[tendenciaDe(l, ref, today).tend]++;
  return n;
}
export type FiltroTendencia = Tendencia | "todos";

function IconChat() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
    </svg>
  );
}
function IconExterno() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

export function CardsContas({
  linhas,
  loading,
  activities,
  filtroInicial = "todos",
}: {
  linhas: Linha[];
  isSens?: (id: string) => boolean;
  loading: boolean;
  activities?: Record<string, ActivityItem[]> | null;
  filtroInicial?: FiltroTendencia;
}) {
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Tendencia | "todos">(filtroInicial);
  const cal = calendarSP();
  const router = useRouter();
  const [feedbackDe, setFeedbackDe] = useState<string | null>(null);
  const [agora] = useState(() => Date.now()); // hora em que a aba abriu (pra "otimizada hoje")
  const [vistos, setVistos] = useState<{ periodo: string; ids: string[] }>({ periodo: "", ids: [] });
  const [periodo, setPeriodo] = useState(periodoAtual);
  useEffect(() => {
    fetch("/api/estrategia/prefs?key=cards_vistos", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const v = d?.value as { periodo?: string; ids?: string[] } | null;
        if (v?.periodo && Array.isArray(v.ids)) setVistos({ periodo: v.periodo, ids: v.ids });
      })
      .catch(() => {});
    // a tela pode ficar aberta na virada (00h / 12h): confere a cada minuto
    const t = setInterval(() => setPeriodo(periodoAtual()), 60_000);
    return () => clearInterval(t);
  }, []);
  const ocultos = useMemo(() => new Set(vistos.periodo === periodo ? vistos.ids : []), [vistos, periodo]);
  const marcar = (id: string) => {
    const ids = [...ocultos, id];
    setVistos({ periodo, ids });
    void salvarVistos(periodo, ids);
  };
  const resetar = () => {
    setVistos({ periodo, ids: [] });
    void salvarVistos(periodo, []);
  };

  // datas das 3 colunas de dia
  const dias = useMemo(() => {
    const [y, m, d] = cal.today.split("-").map(Number);
    return [2, 1, 0].map((k) => {
      const dt = new Date(Date.UTC(y, m - 1, d - k));
      return { ymd: dt.toISOString().slice(0, 10), rot: `${DIAS[dt.getUTCDay()]} ${String(dt.getUTCDate()).padStart(2, "0")}` };
    });
  }, [cal.today]);
  const inicioMes = `${cal.today.slice(0, 8)}01`;
  // referência da tendência: os 7 dias fechados antes de ontem (de 8 a 2 dias atrás)
  const ref7 = useMemo(() => ref7De(cal.today), [cal.today]);

  const todos = useMemo(() => {
    return linhas
      .filter((l) => !ocultos.has(l.id))
      .map((l) => {
        const pts = l.daily ?? [];
        const dia = (ymd: string): Sum => pts.find((p) => p.date === ymd) ?? { spend: 0, results: 0 };
        const [ante, ontem, hoje] = dias.map((x) => dia(x.ymd));
        const mes = l.nums?.periods?.m ?? somar(pts.filter((p) => p.date >= inicioMes && p.date <= cal.today));
        const ideal = l.cpaTarget && l.cpaTarget > 0 ? l.cpaTarget : null;
        const { tend, delta, rec, cBase } = tendenciaDe(l, ref7, cal.today);
        const cRec = cpaNum(rec);
        const score = cRec == null ? -1 : cRec === Infinity ? 999 : cRec / (ideal ?? cRec);
        return { l, ante, ontem, hoje, mes, ideal, rec, tend, delta, score, cBase };
      })
      .sort(
        (a, b) =>
          ORDEM_TEND[a.tend] - ORDEM_TEND[b.tend] ||
          (a.tend === "piorando" ? (b.delta ?? 0) - (a.delta ?? 0) : a.tend === "melhorando" ? (a.delta ?? 0) - (b.delta ?? 0) : b.score - a.score),
      );
  }, [linhas, ocultos, dias, inicioMes, ref7, cal.today]);

  const conta = (t: Tendencia) => todos.filter((c) => c.tend === t).length;
  const cards = useMemo(() => {
    const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const q = flat(busca.trim());
    return todos.filter((c) => (filtro === "todos" || c.tend === filtro) && (!q || flat(`${c.l.name} ${c.l.responsible ?? ""}`).includes(q)));
  }, [todos, filtro, busca]);

  const semDados = linhas.length > 0 && linhas.every((l) => !l.daily);
  const chips: Array<{ k: Tendencia | "todos"; label: string; n: number }> = [
    { k: "todos", label: "Todas", n: todos.length },
    { k: "piorando", label: "Piorando", n: conta("piorando") },
    { k: "estavel", label: "Estáveis", n: conta("estavel") },
    { k: "melhorando", label: "Melhorando", n: conta("melhorando") },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Tendência" className="flex rounded-lg bg-zinc-100 p-0.5 dark:bg-[#14223F]">
          {chips.map((c) => {
            const on = filtro === c.k;
            return (
              <button
                key={c.k}
                onClick={() => setFiltro(c.k)}
                aria-pressed={on}
                className={`h-8 rounded-md px-3 text-sm font-medium transition-colors ${
                  on ? "bg-white text-zinc-900 shadow-sm dark:bg-[#0D1830] dark:text-white" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                {c.label} <span className="tabular-nums opacity-70">{c.n}</span>
              </button>
            );
          })}
        </div>
        <span
          className="cursor-help text-xs text-zinc-500 underline decoration-dotted underline-offset-2"
          title={`Tendência = CPA de ontem + hoje comparado com o CPA dos 7 dias anteriores (sem contar ontem e hoje). Piorando: ${Math.round(LIMIAR * 100)}% ou mais acima (ou gastou sem conversa). Melhorando: ${Math.round(LIMIAR * 100)}% ou mais abaixo. Cores do CPA: verde no ideal, laranja acima, vermelho 3x o ideal.`}
        >
          como é calculado?
        </span>
        {loading ? <span className="text-xs text-zinc-500">Atualizando hoje…</span> : null}
        <div className="ml-auto flex items-center gap-2">
          {ocultos.size > 0 ? (
            <span className="flex items-center gap-2 text-xs text-zinc-500">
              {ocultos.size} {ocultos.size === 1 ? "vista" : "vistas"} (voltam às {periodo.endsWith("T12") ? "00h" : "12h"})
              <button onClick={resetar} className="h-8 rounded-lg border border-zinc-300 px-2.5 text-sm font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">
                Mostrar de novo
              </button>
            </span>
          ) : null}
          <label htmlFor="cc-busca" className="sr-only">Buscar conta</label>
          <input
            id="cc-busca"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Conta ou gestor"
            className="h-9 w-48 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]"
          />
        </div>
      </div>
      {semDados ? <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">Clique em Atualizar pra carregar os números.</div> : null}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(380px,1fr))] gap-3">
        {cards.map(({ l, ante, ontem, hoje, mes, ideal, tend, delta, cBase }) => {
          const t = TEND[tend];
          const cols: Array<{ rot: string; sub: string; s: Sum; hoje?: boolean }> = [
            { rot: "Anteontem", sub: dias[0].rot, s: ante },
            { rot: "Ontem", sub: dias[1].rot, s: ontem },
            { rot: "Hoje", sub: "até agora", s: hoje, hoje: true },
            { rot: "Mês", sub: "desde o dia 1", s: mes },
          ];
          return (
            <div key={l.id} className={`flex flex-col rounded-2xl border bg-white dark:bg-[#0D1830] ${t.borda}`}>
              <div className="flex items-start gap-2.5 px-4 pt-3.5 pb-3">
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() => marcar(l.id)}
                  aria-label={`Marcar ${l.name} como vista`}
                  title="Marcar como vista (sai da tela até 00h ou 12h)"
                  className="mt-1 h-4 w-4 flex-none cursor-pointer accent-blue-600"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold" title={l.name}>{l.name}</span>
                    <span
                      className={`flex-none rounded-md px-1.5 py-0.5 text-xs font-semibold ${t.badge}`}
                      title={cBase != null && Number.isFinite(cBase) ? `CPA de ontem + hoje × CPA dos 7 dias anteriores (${brl(cBase)})` : undefined}
                    >
                      {t.label}
                      {delta != null && Number.isFinite(delta) ? ` ${delta > 0 ? "+" : "−"}${Math.round(Math.abs(delta) * 100)}%` : ""}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-zinc-500">
                    {l.responsible ?? "sem responsável"} · {ideal ? `ideal ${brl(ideal)}` : "sem CPA ideal"}
                    {l.dailyBudget != null ? ` · orçamento ${brl(l.dailyBudget, 0)}/dia` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFeedbackDe(l.id)}
                  title="Enviar feedback pro cliente"
                  aria-label={`Enviar feedback de ${l.name}`}
                  className="flex-none rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/5 dark:hover:text-white"
                >
                  <IconChat />
                </button>
                <a
                  href={adsManagerUrl(l.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Abrir no Gerenciador de Anúncios"
                  aria-label={`Abrir ${l.name} no Gerenciador de Anúncios`}
                  className="flex-none rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/5 dark:hover:text-white"
                >
                  <IconExterno />
                </a>
              </div>

              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col className="w-[22%]" />
                  <col />
                  <col />
                  <col />
                  <col />
                </colgroup>
                <thead>
                  <tr className="text-xs text-zinc-500">
                    <th className="pb-1.5 pl-4" />
                    {cols.map((c) => (
                      <th key={c.rot} className={`px-1 pb-1.5 text-right font-medium last:pr-4 ${c.hoje ? "text-blue-700 dark:text-blue-300" : ""}`}>
                        <div className="font-semibold">{c.rot}</div>
                        <div className="text-[11px] font-normal opacity-80">{c.sub}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  <tr className="border-t border-zinc-100 dark:border-white/[0.06]">
                    <th scope="row" className="py-2 pl-4 text-left text-xs font-medium text-zinc-500">CPA</th>
                    {cols.map((c) => (
                      <td key={c.rot} className={`px-1 py-2 text-right font-bold last:pr-4 ${COR_CPA[nivel(c.s.spend, c.s.results, ideal)]} ${c.hoje ? "bg-blue-600/[0.05] dark:bg-blue-400/[0.06]" : ""}`}>
                        {c.s.spend > 0 && c.s.results === 0 ? <span className="text-xs">sem conv.</span> : cpaTxt(c.s.spend, c.s.results)}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-t border-zinc-100 dark:border-white/[0.06]">
                    <th scope="row" className="py-2 pl-4 text-left text-xs font-medium text-zinc-500">Conversas</th>
                    {cols.map((c) => (
                      <td key={c.rot} className={`px-1 py-2 text-right font-semibold last:pr-4 ${c.hoje ? "bg-blue-600/[0.05] dark:bg-blue-400/[0.06]" : ""}`}>{c.s.results}</td>
                    ))}
                  </tr>
                  <tr className="border-t border-zinc-100 dark:border-white/[0.06]">
                    <th scope="row" className="py-2 pl-4 text-left text-xs font-medium text-zinc-500">Investido</th>
                    {cols.map((c) => (
                      <td key={c.rot} className={`px-1 py-2 text-right text-zinc-600 last:pr-4 dark:text-zinc-300 ${c.hoje ? "bg-blue-600/[0.05] dark:bg-blue-400/[0.06]" : ""}`}>
                        {c.s.spend > 0 ? brl(c.s.spend, 0) : "—"}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>

              <div className="mt-auto border-t border-zinc-100 px-4 py-2.5 text-xs dark:border-white/[0.06]">
                <Otimizacao agora={agora} acts={activities ? (activities[l.id] ?? activities[`act_${l.id}`] ?? null) : undefined} />
              </div>
            </div>
          );
        })}
      </div>
      {cards.length === 0 ? <div className="py-8 text-center text-sm text-zinc-500">Nenhuma conta nesse filtro.</div> : null}
      {feedbackDe ? (
        <NovoFeedbackPrint
          clienteId={feedbackDe}
          enviarAqui
          periodoInicial="oh"
          onClose={() => setFeedbackDe(null)}
          onCreated={() => {
            setFeedbackDe(null);
            router.push("/estrategia/feedback");
          }}
        />
      ) : null}
    </div>
  );
}
