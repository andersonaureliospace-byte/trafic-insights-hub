"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SolicitacaoRapida } from "@/components/estrategia/solicitacoes";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";
import { usePriorityOptions } from "@/lib/priority-context";
import { FocoDescricao } from "@/components/foco/foco-descricao";
import {
  CPA_PERIODS,
  calendarSP,
  closedDaysIn,
  cpaOf,
  cpaSortKey,
  cpaTone,
  ritmoOf,
  ritmoTone,
  investimentoBaixo,
  type CpaPeriod,
  type Tone,
} from "@/lib/estrategia/calc";
import { IconSearch } from "./icons";
import type { ActivityItem } from "@/lib/estrategia/activities";
import { useEstr } from "./shell";
import { Card, Pill, ago, fmtBRL, fmtCpa } from "./ui";
import type { Linha } from "./use-carteira";
import { AvisarGestores } from "./avisar-gestores";
import { FichaCliente, pendenciasFicha } from "./ficha-cliente";

// Etapa 238/243: Tráfego → Acompanhamento. Uma linha por conta, sem rolagem lateral:
// conta · responsável · prioridade · investimento no período · orçamento diário (em dia / atrasado / adiantado) · leads · CPA · otimização · ações.
// A coluna Ofertas saiu do quadro (não está sendo usada); os emojis viraram texto ou ícone simples.



const OPT_STALE_DAYS = 3;
const dataHojeBR = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function PinIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 17v5" />
      <path d="M9 10.76V6h6v4.76a2 2 0 0 0 .59 1.42L17 13.6V16H7v-2.4l1.41-1.42A2 2 0 0 0 9 10.76Z" />
      <path d="M8 3h8" />
    </svg>
  );
}

// Etapa 341: Ritmo = orçamento diário ligado agora + se a conta está atrasada/adiantada com a verba até ontem (faixa de R$ 10).
// O orçamento só fica vermelho quando está abaixo de 60% do ritmo médio (verba ÷ dias do mês).
function ritmoTexto(gap: number): string {
  if (Math.abs(gap) < 10) return "em dia";
  return gap > 0 ? `${fmtBRL(gap)} atrasado` : `${fmtBRL(-gap)} adiantado`;
}
const PIN_KEY = "estr_pin";
const PRIO_KEY = "estr_prio_filtro";

// Dez/2026: períodos mais usados em botões; o resto fica no "Outros…".
const PERIODOS_RAPIDOS: Array<{ id: CpaPeriod; label: string }> = [
  { id: "h", label: "Hoje" },
  { id: "o", label: "Ontem" },
  { id: "u3", label: "3 dias" },
  { id: "u7", label: "7 dias" },
  { id: "m", label: "Mês" },
];
// Prioridade em barrinhas na cor dela (4 = crítica).
const PRIO_NIVEL: Record<string, number> = { critica: 4, alta: 3, media: 2, baixa: 1 };
const TONE_TXT: Record<Tone, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-red-600 dark:text-red-400",
  info: "text-blue-600 dark:text-blue-400",
  off: "text-zinc-900 dark:text-zinc-100",
};

// Título de coluna que ordena ao clicar (a regra das cores fica no balão do mouse).
function ColSort({ label, ativo, onClick, dica }: { label: string; ativo: boolean; onClick: () => void; dica: string }) {
  return (
    <button
      onClick={onClick}
      title={dica}
      className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-zinc-900 dark:hover:text-white ${ativo ? "text-zinc-900 dark:text-white" : ""}`}
    >
      {label}
      <span aria-hidden="true" className={ativo ? "opacity-100" : "opacity-0"}>↓</span>
      <span className="sr-only">{ativo ? "(ordenado)" : "(clique pra ordenar)"}</span>
    </button>
  );
}

export function Otimizacao({ acts, failed, now }: { acts: ActivityItem[] | undefined; failed: boolean; now: number }) {
  if (failed) return <span className="text-xs text-zinc-400">—</span>;
  if (!acts) return <span className="text-xs text-zinc-400">…</span>;
  const last = acts.find((a) => a.relevant);
  if (!last) return <Pill tone="bad" title="Nenhuma otimização relevante nos últimos 7 dias">+7 d</Pill>;
  const days = (now - Date.parse(last.time)) / 86_400_000;
  return (
    <span title={`${last.what}${last.object ? ` — ${last.object}` : ""}${last.actor ? ` (${last.actor})` : ""}`}>
      <Pill tone={days >= OPT_STALE_DAYS ? "bad" : days >= 1 ? "warn" : "ok"}>{ago(last.time).replace(/^há /, "")}</Pill>
    </span>
  );

}

// Balão da descrição (o mesmo quadro do Foco), ao lado do botão.
// Etapa 296: o botão "Ficha" abre a ficha do cliente num painel lateral à direita (como em Clientes), com a descrição do Asana
// embaixo. O quadro continua visível e clicável; clicar em "Ficha" de outra linha troca o cliente do painel.
export function FichaLateral({ l, onClose, onSaved, readOnly = false }: { l: Linha; onClose: () => void; onSaved?: () => void; readOnly?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <aside
      role="dialog"
      aria-label={`Ficha de ${l.name}`}
      style={{ paddingTop: "env(safe-area-inset-top)" }}
      className="fixed top-0 right-0 bottom-0 z-40 flex w-full flex-col md:top-14 md:max-w-[24rem] md:!pt-0 border-l border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#0D1830]"
    >
      <div className="flex items-start justify-between gap-2 border-b border-zinc-200 px-5 py-3 dark:border-white/10">
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{l.name}</div>
          <div className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Ficha do cliente</div>
        </div>
        <button onClick={onClose} aria-label="Fechar" className="text-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">✕</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <FichaCliente key={l.id} id={l.id} titulo={false} descricao={readOnly} onSaved={onSaved} onArchived={() => { onSaved?.(); onClose(); }} />
        {!readOnly ? (
          <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-white/10">
            <div className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Descrição no Asana</div>
            <div className="h-72 overflow-hidden rounded-lg border border-zinc-200 dark:border-white/10">
              <FocoDescricao key={l.id} accountId={l.id} />
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export function Acompanhamento({
  linhas,
  activities,
  activitiesFailed,
  pagamento,
  onClienteSalvo,
  soSensiveis = false,
  onSoSensiveis,
  nSensiveis = 0,
  dataAt = null,
}: {
  linhas: Linha[];
  activities: Record<string, ActivityItem[]> | null;
  activitiesFailed: string[];
  // Etapa 284: contas com erro de pagamento ou sem saldo → linha vermelha (id da conta → motivo)
  pagamento?: Record<string, string>;
  // Etapa 296: depois de salvar a ficha, recarrega o quadro
  onClienteSalvo?: () => void;
  // Filtro "Só sensíveis" (substituiu a aba "Sensíveis e críticas")
  soSensiveis?: boolean;
  onSoSensiveis?: (v: boolean) => void;
  nSensiveis?: number;
  // Quando os números da carteira foram buscados na Meta (o cache do navegador pode ser de outro dia).
  dataAt?: number | null;
}) {
  const { ui, setUi, role } = useEstr();
  const isGestor = role === "gestor"; // Etapa 352: gestor sem "Avisar gestores" ou coluna Responsável; ficha em modo de leitura.
  const { options } = usePriorityOptions();
  const [desc, setDesc] = useState<{ l: Linha } | null>(null);
  const [filtroOtimizado, setFiltroOtimizado] = useState<"todos" | "otimizado" | "pendente">("todos");
  const [todaySP, setTodaySP] = useState(dataHojeBR);
  const [otimizadosLocais, setOtimizadosLocais] = useState<Record<string, { dia: string; valor: boolean }>>({});
  const [salvandoOtimizados, setSalvandoOtimizados] = useState<Set<string>>(new Set());
  const [errosOtimizados, setErrosOtimizados] = useState<Record<string, string>>({});
  // Etapa 248: pesquisa (nome, responsável, grupo do WhatsApp, ID) e conta fixada (as outras ficam com os números embaçados).
  const [q, setQ] = useState("");
  // Dez/2026: "/" leva direto pra pesquisa (quando não está digitando em outro campo).
  const buscaRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      buscaRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const [pinned, setPinned] = useState<string | null>(null);
  // Etapa 272: contas marcadas pro "Avisar gestores"
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [avisar, setAvisar] = useState(false);
  // Etapa 340: filtro por prioridade ("" = todas, "__none" = sem prioridade), lembrado neste navegador
  const [prioFiltro, setPrioFiltro] = useState("");
  // tipo de pagamento de cada conta (pra saber se a ficha tem pendência)
  const [pay, setPay] = useState<Record<string, { type: string | null; alertThreshold: number | null }> | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setTodaySP(dataHojeBR()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const otimizadoHoje = useCallback((l: Linha) => {
    const local = otimizadosLocais[l.id];
    if (local?.dia === todaySP) return local.valor;
    return l.tabOptimized && l.tabOptimizedDate === todaySP;
  }, [otimizadosLocais, todaySP]);
  async function marcarOtimizado(l: Linha, value: boolean) {
    const anterior = otimizadoHoje(l);
    setOtimizadosLocais((cur) => ({ ...cur, [l.id]: { dia: todaySP, valor: value } }));
    setSalvandoOtimizados((cur) => new Set(cur).add(l.id));
    setErrosOtimizados((cur) => ({ ...cur, [l.id]: "" }));
    try {
      const d = await fetch("/api/account-bindings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ad_account_id: l.rawId, tab_optimized: value }),
      }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      onClienteSalvo?.();
    } catch (e) {
      setOtimizadosLocais((cur) => ({ ...cur, [l.id]: { dia: todaySP, valor: anterior } }));
      setErrosOtimizados((cur) => ({ ...cur, [l.id]: (e as Error).message || "Não foi possível salvar." }));
    } finally {
      setSalvandoOtimizados((cur) => {
        const next = new Set(cur);
        next.delete(l.id);
        return next;
      });
    }
  }
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- filtro lembrado neste navegador
      setPrioFiltro(localStorage.getItem(PRIO_KEY) ?? "");
    } catch {
      /* sem armazenamento */
    }
  }, []);
  const carregarPay = useCallback(() =>
    fetch("/api/pix-accounts", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const m: Record<string, { type: string | null; alertThreshold: number | null }> = {};
        for (const r of (d.pixAccounts ?? []) as Array<{ ad_account_id: string; payment_type: string | null; alert_threshold: number | null }>) {
          m[r.ad_account_id.replace(/^act_/, "")] = { type: r.payment_type, alertThreshold: r.alert_threshold };
        }
        setPay(m);
      })
      .catch(() => {}), []);
  useEffect(() => {
    void carregarPay();
  }, [carregarPay]);
  function trocarPrio(v: string) {
    setPrioFiltro(v);
    try {
      localStorage.setItem(PRIO_KEY, v);
    } catch {
      /* só nesta sessão */
    }
  }
  const marcar = (id: string) =>
    setMarcadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- conta fixada guardada neste navegador
      setPinned(localStorage.getItem(PIN_KEY));
    } catch {
      /* sem armazenamento */
    }
  }, []);
  function togglePin(id: string) {
    const next = pinned === id ? null : id;
    setPinned(next);
    try {
      if (next) localStorage.setItem(PIN_KEY, next);
      else localStorage.removeItem(PIN_KEY);
    } catch {
      /* só nesta sessão */
    }
  }
  const [now] = useState(() => Date.now());
  const period = (CPA_PERIODS.some((p) => p.id === ui.period) ? ui.period : "u3") as CpaPeriod;
  const cal = useMemo(() => calendarSP(), []);
  // Ritmo (atrasado/adiantado) usa o dia em que os números foram buscados — senão, com o cache de ontem, comparava a meta
  // até hoje com o gasto só até anteontem e a conta aparecia "atrasada" a mais (um dia inteiro de gasto).
  const calDados = useMemo(() => (dataAt ? calendarSP(new Date(dataAt)) : cal), [dataAt, cal]);
  // Etapa 306: período personalizado (duas datas). As datas ficam lembradas neste navegador.
  const custom = ui.period === "custom";
  const addD = (ymd: string, k: number) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10);
  };
  const minDia = addD(cal.today, -(Math.min(62, Math.max(41, cal.day + 31)) - 1)); // o que a busca da carteira traz
  const [de, setDe] = useState(() => addD(cal.today, -3));
  const [ate, setAte] = useState(() => addD(cal.today, -1));
  useEffect(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem("estr_periodo_custom") ?? "null") as { de?: string; ate?: string } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- datas lembradas neste navegador
      if (v?.de) setDe(v.de);
      if (v?.ate) setAte(v.ate);
    } catch {
      /* sem armazenamento */
    }
  }, []);
  const guardarDatas = (d: string, a: string) => {
    try {
      window.localStorage.setItem("estr_periodo_custom", JSON.stringify({ de: d, ate: a }));
    } catch {
      /* só nesta sessão */
    }
  };
  const [ini, fim] = de <= ate ? [de, ate] : [ate, de];
  const fmtDia = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  const periodLabel = custom ? `de ${fmtDia(ini)} a ${fmtDia(fim)}` : (CPA_PERIODS.find((p) => p.id === period)?.label ?? period).toLowerCase();

  const rows = useMemo(() => {
    const flat = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const terms = flat(q).split(/\s+/).filter(Boolean);
    const porStatus = isGestor && filtroOtimizado !== "todos" ? linhas.filter((l) => otimizadoHoje(l) === (filtroOtimizado === "otimizado")) : linhas;
    const porPrio = prioFiltro ? porStatus.filter((l) => (prioFiltro === "__none" ? !l.priority : l.priority === prioFiltro)) : porStatus;
    const found = terms.length
      ? porPrio.filter((l) => {
          const hay = flat(`${l.name} ${l.responsible ?? ""} ${l.waGroup ?? ""} ${l.id}`);
          return terms.every((t) => hay.includes(t));
        })
      : porPrio;
    const list = found.map((l) => {
      const r = ritmoOf(l.monthly, l.nums?.untilYesterday ?? 0, calDados);
      const sum = custom
        ? l.daily
          ? l.daily.filter((p) => p.date >= ini && p.date <= fim).reduce((a, p) => ({ spend: a.spend + p.spend, results: a.results + p.results }), { spend: 0, results: 0 })
          : null
        : (l.nums?.periods?.[period] ?? null);
      return { l, r, spend: sum?.spend ?? null, leads: sum ? sum.results : null, cpa: sum ? cpaOf(sum) : null };
    });
    const by = ui.sort;
    const rank: Record<string, number> = { inauguracao: 0, critica: 1, alta: 2, media: 3, baixa: 4 };
    list.sort((a, b) => {
      if (by === "nome") return a.l.name.localeCompare(b.l.name, "pt-BR");
      if (by === "responsavel") {
        // Sem responsável vai pro fim; dentro do mesmo responsável, por nome da conta.
        const ra = a.l.responsible ?? "\uffff";
        const rb = b.l.responsible ?? "\uffff";
        return ra.localeCompare(rb, "pt-BR") || a.l.name.localeCompare(b.l.name, "pt-BR");
      }
      if (by === "ritmo") return Math.abs(b.r.gap ?? 0) - Math.abs(a.r.gap ?? 0); // antigo (quem tinha salvo continua igual)
      // Etapa 359: Ritmo separado — gap > 0 = atrasado (gastou abaixo do ritmo), gap < 0 = adiantado (acima). Sem dado vai pro fim.
      if (by === "ritmo_atrasado") return (b.r.gap ?? -Infinity) - (a.r.gap ?? -Infinity);
      if (by === "ritmo_adiantado") return (a.r.gap ?? Infinity) - (b.r.gap ?? Infinity);
      if (by === "otim") {
        const t = (id: string) => {
          const x = activities?.[id]?.find((e) => e.relevant);
          return x ? Date.parse(x.time) : 0;
        };
        return t(a.l.id) - t(b.l.id);
      }
      if (by === "prioridade") return (rank[a.l.priority ?? ""] ?? 5) - (rank[b.l.priority ?? ""] ?? 5);
      return cpaSortKey(b.cpa, b.l.cpaTarget) - cpaSortKey(a.cpa, a.l.cpaTarget);
    });
    // Conta fixada sempre no topo.
    if (pinned) {
      const i = list.findIndex((x) => x.l.id === pinned);
      if (i > 0) list.unshift(...list.splice(i, 1));
    }
    return list;
  }, [linhas, period, custom, ini, fim, ui.sort, cal, calDados, activities, q, pinned, prioFiltro, isGestor, filtroOtimizado, otimizadoHoje]);
  const nPrio = (id: string) => linhas.filter((l) => (id === "__none" ? !l.priority : l.priority === id)).length;
  const pinnedVisible = !!pinned && linhas.some((l) => l.id === pinned);

  const clip = closedDaysIn(period, cal);
  // Com o filtro num gestor só, a coluna Responsável repetiria o mesmo nome em todas as linhas: some.
  const showResp = !isGestor && (!ui.resp || ui.resp === "__none");
  const selectCls = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";
  const th = "px-2 py-3 font-semibold";

  return (
    <div className={`flex flex-col gap-3 ${desc ? "lg:pr-[24.5rem]" : ""}`}>
      <Card className="overflow-visible">
        {/* Dez/2026: barra de filtros única — período em botões, prioridade, sensíveis, ordenar e busca (atalho "/"). */}
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
          <div role="group" aria-label="Período" className="flex rounded-lg bg-zinc-100 p-0.5 dark:bg-[#14223F]">
            {PERIODOS_RAPIDOS.map((p) => {
              const on = !custom && period === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setUi({ period: p.id })}
                  aria-pressed={on}
                  className={`h-8 rounded-md px-3 text-sm font-medium transition-colors ${
                    on ? "bg-white text-zinc-900 shadow-sm dark:bg-[#0D1830] dark:text-white" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <select
            aria-label="Outros períodos"
            value={custom ? "custom" : PERIODOS_RAPIDOS.some((p) => p.id === period) ? "" : period}
            onChange={(e) => e.target.value && setUi({ period: e.target.value })}
            className={`${selectCls} ${custom || !PERIODOS_RAPIDOS.some((p) => p.id === period) ? "border-blue-500 ring-1 ring-blue-500/40" : ""}`}
          >
            <option value="">Outros…</option>
            {CPA_PERIODS.filter((p) => !PERIODOS_RAPIDOS.some((r) => r.id === p.id)).map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
            <option value="custom">Personalizado</option>
          </select>
          {custom ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <label htmlFor="estr-de" className="text-xs text-zinc-500">De</label>
              <input
                id="estr-de"
                type="date"
                value={de}
                min={minDia}
                max={cal.today}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setDe(e.target.value);
                  guardarDatas(e.target.value, ate);
                }}
                className={selectCls}
              />
              <label htmlFor="estr-ate" className="text-xs text-zinc-500">até</label>
              <input
                id="estr-ate"
                type="date"
                value={ate}
                min={minDia}
                max={cal.today}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setAte(e.target.value);
                  guardarDatas(de, e.target.value);
                }}
                className={selectCls}
              />
              {ini < minDia ? <span className="text-xs text-amber-600 dark:text-amber-400">Só dá até {fmtDia(minDia)} pra trás</span> : null}
              {linhas.length > 0 && linhas.every((l) => !l.daily) ? <span className="text-xs text-amber-600 dark:text-amber-400">Clique em Atualizar pra usar o personalizado</span> : null}
            </span>
          ) : null}
          {!custom && clip.got < clip.wanted ? (
            <span className="text-xs text-amber-600 dark:text-amber-400">
              Só o mês atual: {clip.got === 0 ? "nenhum dia fechado ainda" : `${clip.got} dia${clip.got > 1 ? "s" : ""} fechado${clip.got > 1 ? "s" : ""}`}
              {period === "h" || period.endsWith("h") ? " + hoje" : ""}
            </span>
          ) : null}
          <select
            id="estr-prio"
            aria-label="Filtrar por prioridade"
            value={prioFiltro}
            onChange={(e) => trocarPrio(e.target.value)}
            className={`${selectCls} ${prioFiltro ? "border-blue-500 ring-1 ring-blue-500/40" : ""}`}
          >
            <option value="">Prioridade: todas ({linhas.length})</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label} ({nPrio(o.id)})
              </option>
            ))}
            <option value="__none">Sem prioridade ({nPrio("__none")})</option>
          </select>
          {isGestor ? (
            <div role="group" aria-label="Filtrar por otimização diária" className="flex h-9 items-center gap-0.5 rounded-lg border border-zinc-300 p-0.5 text-sm dark:border-white/10">
              {([
                ["todos", `Todos (${linhas.length})`],
                ["otimizado", `Otimizado (${linhas.filter(otimizadoHoje).length})`],
                ["pendente", `Pendente (${linhas.length - linhas.filter(otimizadoHoje).length})`],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFiltroOtimizado(value)}
                  aria-pressed={filtroOtimizado === value}
                  className={`h-8 rounded-md px-2.5 font-medium transition-colors ${filtroOtimizado === value ? "bg-blue-600 text-white" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          {onSoSensiveis ? (
            <button
              onClick={() => onSoSensiveis(!soSensiveis)}
              aria-pressed={soSensiveis}
              title="Contas marcadas como sensíveis na ficha do cliente"
              className={`h-9 rounded-lg border px-3 text-sm font-medium transition-colors ${
                soSensiveis
                  ? "border-blue-600 bg-blue-600 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-[#071225]"
                  : "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/5"
              }`}
            >
              Só sensíveis · {nSensiveis}
            </button>
          ) : null}
          <select id="estr-sort" aria-label="Ordenar" value={ui.sort} onChange={(e) => setUi({ sort: e.target.value })} className={selectCls}>
            <option value="cpa">Ordenar: pior CPA</option>
            <option value="ritmo_atrasado">Ordenar: mais atrasado</option>
            <option value="ritmo_adiantado">Ordenar: mais adiantado</option>
            {ui.sort === "ritmo" ? <option value="ritmo">Ordenar: ritmo mais longe da meta</option> : null}
            <option value="otim">Ordenar: otimização mais antiga</option>
            <option value="prioridade">Ordenar: prioridade</option>
            <option value="nome">Ordenar: nome</option>
            <option value="responsavel">Ordenar: responsável</option>
          </select>
          {pinnedVisible ? (
            <button
              onClick={() => togglePin(pinned as string)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600/10 px-3 text-sm font-medium text-blue-700 dark:text-blue-300"
              title="Tirar a conta fixada (volta a mostrar os números de todas)"
            >
              <PinIcon on /> {linhas.find((l) => l.id === pinned)?.name} ✕
            </button>
          ) : null}
          <label className="ml-auto flex h-9 w-full items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 sm:w-72 dark:border-white/10 dark:bg-[#14223F]">
            <span className="text-zinc-400"><IconSearch /></span>
            <input
              ref={buscaRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Pesquisar conta, responsável ou grupo…"
              aria-label="Pesquisar conta, responsável ou grupo"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400"
            />
            {q ? (
              <button onClick={() => setQ("")} aria-label="Limpar pesquisa" className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                ✕
              </button>
            ) : (
              <kbd title="Aperte / pra pesquisar" className="rounded border border-zinc-300 px-1.5 text-xs text-zinc-400 dark:border-white/10">/</kbd>
            )}
          </label>
        </div>

        {/* Dez/2026: no celular a tabela vira cards (mesmos números e ações da tabela, um embaixo do outro). */}
        <div className="flex flex-col gap-3 p-3 md:hidden">
          {rows.map(({ l, r, spend, leads, cpa }) => {
            const prio = options.find((o) => o.id === l.priority);
            const marcada = marcadas.has(l.id);
            const tone: Tone = cpa === Infinity ? "bad" : cpaTone(cpa, l.cpaTarget);
            const { baixo } = investimentoBaixo(l.dailyBudget, r);
            const rt = ritmoTone(r.gap);
            const pctMes = l.monthly && l.nums ? l.nums.monthSpend / l.monthly : null;
            const fichaPay = pay?.[l.id];
            const falta = pay ? pendenciasFicha(l, fichaPay?.type ?? null, fichaPay?.alertThreshold ?? null) : [];
            return (
              <div
                key={l.id}
                className={`rounded-2xl border p-3.5 ${
                  pagamento?.[l.id]
                    ? "border-red-500/60 bg-red-500/[0.06]"
                    : marcada
                      ? "border-blue-500/60 bg-blue-600/[0.06]"
                      : "border-zinc-200 bg-white dark:border-white/10 dark:bg-white/[0.03]"
                }`}
              >
                <div className="flex items-start gap-3">
                  {isGestor ? null : (
                    <input type="checkbox" checked={marcada} onChange={() => marcar(l.id)} aria-label={`Marcar ${l.name}`} className="mt-1 h-5 w-5 shrink-0 accent-blue-600" />
                  )}
                  <div className="min-w-0 flex-1">
                    <a href={adsManagerUrl(l.id)} target="_blank" rel="noopener noreferrer" className="block truncate text-[15px] font-semibold">
                      {l.name}
                    </a>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                      {showResp ? <span>{l.responsible ?? "sem responsável"}</span> : null}
                      {prio ? (
                        <span className="font-semibold" style={{ color: prio.color }}>
                          {prio.label}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {l.nums ? (
                      <>
                        <div className={`text-xl leading-tight font-bold ${TONE_TXT[tone]}`}>{fmtCpa(cpa)}</div>
                        {l.cpaTarget != null ? <div className="text-xs text-zinc-500">ideal {fmtBRL(l.cpaTarget)}</div> : null}
                      </>
                    ) : (
                      <span className="text-xs text-zinc-400">—</span>
                    )}
                  </div>
                </div>
                {pagamento?.[l.id] ? <div className="mt-2 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white">{pagamento[l.id]}</div> : null}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="min-w-0 rounded-xl bg-zinc-100 px-2.5 py-2 dark:bg-white/[0.05]">
                    <div className="text-[11px] text-zinc-500">Ritmo</div>
                    <div className={`truncate text-sm font-semibold ${baixo ? "text-red-600 dark:text-red-400" : ""}`}>
                      {l.dailyBudget === undefined ? "…" : l.dailyBudget == null ? "—" : `${fmtBRL(l.dailyBudget)}/dia`}
                    </div>
                    {r.gap != null ? (
                      <div className={`truncate text-[11px] font-medium ${rt === "ok" ? "text-emerald-600 dark:text-emerald-400" : rt === "warn" ? "text-amber-600 dark:text-amber-400" : "text-zinc-500"}`}>
                        {ritmoTexto(r.gap)}
                      </div>
                    ) : null}
                  </div>
                  <div className="min-w-0 rounded-xl bg-zinc-100 px-2.5 py-2 dark:bg-white/[0.05]">
                    <div className="text-[11px] text-zinc-500">Investido · {periodLabel}</div>
                    <div className="truncate text-sm font-semibold">{spend != null ? fmtBRL(spend) : "—"}</div>
                    {pctMes != null ? <div className="truncate text-[11px] text-zinc-500">{Math.round(pctMes * 100)}% da verba</div> : null}
                  </div>
                  <div className="min-w-0 rounded-xl bg-zinc-100 px-2.5 py-2 dark:bg-white/[0.05]">
                    <div className="text-[11px] text-zinc-500">Leads</div>
                    <div className="text-sm font-semibold">{l.nums && leads != null ? new Intl.NumberFormat("pt-BR").format(Math.round(leads)) : "—"}</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2 text-xs">
                  {isGestor ? (
                    <label className="inline-flex items-center gap-1.5 font-medium">
                      <input
                        type="checkbox"
                        checked={otimizadoHoje(l)}
                        disabled={salvandoOtimizados.has(l.id)}
                        onChange={(e) => void marcarOtimizado(l, e.target.checked)}
                        aria-label={`Marcar ${l.name} como otimizado hoje`}
                        className="h-5 w-5 accent-emerald-600 disabled:opacity-50"
                      />
                      {salvandoOtimizados.has(l.id) ? "Salvando…" : otimizadoHoje(l) ? "Otimizado" : "Pendente"}
                    </label>
                  ) : (
                    <span className={`font-semibold ${otimizadoHoje(l) ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-400"}`}>{otimizadoHoje(l) ? "✓ Otimizado hoje" : "Pendente hoje"}</span>
                  )}
                  <span className="text-zinc-400">·</span>
                  <div className="min-w-0 flex-1">
                    <Otimizacao acts={activities ? (activities[l.id] ?? (activitiesFailed.includes(l.id) ? undefined : [])) : undefined} failed={activitiesFailed.includes(l.id)} now={now} />
                  </div>
                  <button
                    onClick={() => setDesc((cur) => (cur?.l.id === l.id ? null : { l }))}
                    aria-label={`Ficha de ${l.name}${falta.length ? " (com pendências)" : ""}`}
                    className="relative h-9 shrink-0 rounded-lg border border-zinc-300 px-3 font-medium dark:border-white/10"
                  >
                    Ficha
                    {falta.length ? <span className="absolute -top-1.5 -right-1.5 min-w-[1.1rem] rounded-full bg-red-600 px-1 text-[11px] leading-[1.1rem] font-bold text-white">{falta.length}</span> : null}
                  </button>
                </div>
              </div>
            );
          })}
          {rows.length === 0 ? (
            <div className="py-8 text-center text-sm text-zinc-500">{q.trim() ? `Nenhuma conta com "${q.trim()}".` : "Nenhuma conta pra esse responsável."}</div>
          ) : null}
        </div>

        <table className="hidden w-full table-fixed text-sm md:table">
          <colgroup>
            <col className="w-[28%]" />
            <col className="w-[11%]" />
            <col className="w-[12%]" />
            <col className="w-[18%]" />
            <col className="w-[6%]" />
            <col className="w-[8%]" />
            <col className="w-[9%]" />
            <col className="w-[8%]" />
          </colgroup>
          <thead>
            <tr className="text-left text-xs tracking-wide text-zinc-500 uppercase">
              <th className="py-3 pr-2 pl-4 font-semibold">
                <span className="flex items-center gap-3">
                  {isGestor ? null : <input
                    type="checkbox"
                    aria-label="Marcar todas as contas da lista"
                    title="Marcar todas da lista"
                    checked={rows.length > 0 && rows.every((x) => marcadas.has(x.l.id))}
                    onChange={(e) => setMarcadas(e.target.checked ? new Set(rows.map((x) => x.l.id)) : new Set())}
                    className="h-4 w-4 accent-blue-600"
                  />}
                  <ColSort label="Conta" ativo={ui.sort === "nome"} onClick={() => setUi({ sort: "nome" })} dica="Clique pra ordenar por nome. Embaixo do nome: responsável e prioridade (quanto mais barrinhas, mais urgente)." />
                </span>
              </th>
              <th className={th}>
                <ColSort label="CPA" ativo={ui.sort === "cpa"} onClick={() => setUi({ sort: "cpa" })} dica="Custo por lead no período. Verde = no ideal ou abaixo · laranja = até R$ 2 acima · vermelho = mais de R$ 2 acima. Clique pra ordenar pelo pior." />
              </th>
              <th className={th}>
                <ColSort
                  label="Ritmo"
                  ativo={ui.sort === "ritmo_atrasado" || ui.sort === "ritmo_adiantado" || ui.sort === "ritmo"}
                  onClick={() => setUi({ sort: ui.sort === "ritmo_atrasado" ? "ritmo_adiantado" : "ritmo_atrasado" })}
                  dica="Orçamento diário ligado agora (sem AQUECIMENTO) e se a conta está atrasada ou adiantada com a verba até ontem. Orçamento em vermelho = abaixo de 60% do ritmo médio (verba ÷ dias do mês). Clique pra alternar entre mais atrasado e mais adiantado."
                />
              </th>
              <th className={th} title={`Gasto no período (${periodLabel}) e, embaixo, quanto da verba do mês já foi usado`}>Investimento</th>
              <th className={`${th} text-right`} title="Leads/conversas no período escolhido">Leads</th>
              <th className={`${th} text-center`} title="Marcação diária do gestor; volta a pendente à meia-noite em Brasília.">Otimizado hoje</th>
              <th className={th}>
                <ColSort label="Otimização" ativo={ui.sort === "otim"} onClick={() => setUi({ sort: "otim" })} dica="Tempo desde a última mexida do gestor (vermelho = 3 dias ou mais). Clique pra ver primeiro as mais antigas." />
              </th>
              <th className={`${th} pr-4`}>
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ l, r, spend, leads, cpa }) => {
              const prio = options.find((o) => o.id === l.priority);
              const nivel = l.priority ? PRIO_NIVEL[l.priority] : undefined;
              const marcada = marcadas.has(l.id);
              // Com uma conta fixada, as outras ficam com os números embaçados (o nome continua legível).
              const blur = pinnedVisible && l.id !== pinned ? "pointer-events-none select-none blur-[4px] opacity-50" : "";
              const tone: Tone = cpa === Infinity ? "bad" : cpaTone(cpa, l.cpaTarget);
              return (
                <tr
                  key={l.id}
                  className={`group border-t border-zinc-100 align-top dark:border-white/[0.06] ${
                    pagamento?.[l.id]
                      ? "bg-red-500/[0.08] shadow-[inset_3px_0_0_0_rgb(239_68_68)] hover:bg-red-500/[0.12]"
                      : marcada
                        ? "bg-blue-600/[0.06] dark:bg-blue-400/[0.07]"
                        : pinnedVisible && l.id === pinned
                          ? "bg-blue-600/[0.06]"
                          : "hover:bg-zinc-50 dark:hover:bg-white/[0.03]"
                  }`}
                >
                  <td className="py-3 pr-2 pl-4">
                    <div className="flex items-start gap-3">
                      {isGestor ? null : <input
                        type="checkbox"
                        checked={marcada}
                        onChange={() => marcar(l.id)}
                        aria-label={`Marcar ${l.name}`}
                        className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
                      />}
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <a
                            href={adsManagerUrl(l.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate font-semibold hover:text-blue-600 hover:underline dark:hover:text-blue-400"
                            title={`${l.name} — abrir no Gerenciador`}
                          >
                            {l.name}
                          </a>
                          <button
                            onClick={() => togglePin(l.id)}
                            title={pinned === l.id ? "Tirar o fixar" : "Fixar esta conta (as outras ficam embaçadas)"}
                            aria-label={pinned === l.id ? `Tirar o fixar de ${l.name}` : `Fixar ${l.name}`}
                            className={`shrink-0 rounded p-0.5 transition-opacity focus-visible:opacity-100 ${pinned === l.id ? "text-blue-600 opacity-100 dark:text-blue-400" : "text-zinc-500 opacity-0 group-hover:opacity-100"}`}
                          >
                            <PinIcon on={pinned === l.id} />
                          </button>
                          {/* Etapa 377: atalho de solicitação — só aparece na linha com o mouse em cima, ou quando há algo em aberto */}
                          {isGestor ? null : <SolicitacaoRapida clienteId={l.id} clienteNome={l.name} />}
                        </div>
                        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                          {showResp ? <span className="truncate">{l.responsible ?? "sem responsável"}</span> : null}
                          {showResp && prio ? <span aria-hidden="true">·</span> : null}
                          {prio ? (
                            l.priority === "inauguracao" ? (
                              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: prio.color }} title={`Prioridade: ${prio.label}`}>
                                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: prio.color }} aria-hidden="true" />
                                {prio.label}
                              </span>
                            ) : (
                              // Barrinhas na cor da prioridade (4 = crítica)
                              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: prio.color }} title={`Prioridade: ${prio.label}`}>
                                <span className="inline-flex items-end gap-[2px]" aria-hidden="true">
                                  {[1, 2, 3, 4].map((n) => (
                                    <span
                                      key={n}
                                      style={{ height: `${3 + n * 2}px`, backgroundColor: (nivel ?? 1) >= n ? prio.color : undefined }}
                                      className={`w-[3px] rounded-[1px] ${(nivel ?? 1) >= n ? "" : "bg-zinc-300 dark:bg-white/15"}`}
                                    />
                                  ))}
                                </span>
                                {prio.label}
                              </span>
                            )
                          ) : null}
                          {pagamento?.[l.id] ? (
                            <span className="max-w-full truncate rounded-md bg-red-600 px-1.5 py-0.5 font-semibold text-white" title={pagamento[l.id]}>
                              {pagamento[l.id]}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className={`px-2 py-3 ${blur}`}>
                    {l.nums ? (
                      <>
                        <div className={`text-base font-bold ${TONE_TXT[tone]}`}>{fmtCpa(cpa)}</div>
                        {l.cpaTarget != null ? (
                          <div className="text-xs text-zinc-500">
                            ideal {fmtBRL(l.cpaTarget)}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-xs text-zinc-400">—</span>
                    )}
                  </td>
                  <td className={`px-2 py-3 ${blur}`}>
                    {(() => {
                      const { baixo, base } = investimentoBaixo(l.dailyBudget, r);
                      const dica = [
                        base != null ? `Ritmo médio: ${fmtBRL(base)}/dia (verba ÷ dias do mês)` : null,
                        baixo ? "Vermelho: orçamento de hoje abaixo de 60% do ritmo médio" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const rt = ritmoTone(r.gap);
                      return (
                        <div title={dica || undefined}>
                          <div className={`font-semibold ${baixo ? "text-red-600 dark:text-red-400" : ""}`}>
                            {l.dailyBudget === undefined ? "…" : l.dailyBudget == null ? "—" : `${fmtBRL(l.dailyBudget)}/dia`}
                          </div>
                          {r.gap != null ? (
                            <div className={`text-xs font-medium ${rt === "ok" ? "text-emerald-600 dark:text-emerald-400" : rt === "warn" ? "text-amber-600 dark:text-amber-400" : "text-zinc-500"}`}>
                              {ritmoTexto(r.gap)}
                            </div>
                          ) : null}
                        </div>
                      );
                    })()}
                  </td>
                  <td className={`px-2 py-3 ${blur}`}>
                    <div>
                      <span className="font-semibold">{spend != null ? fmtBRL(spend) : "—"}</span>
                      <span className="ml-1 text-xs text-zinc-500">{periodLabel}</span>
                    </div>
                    {l.monthly && l.nums ? (
                      (() => {
                        const pctMes = l.nums.monthSpend / l.monthly;
                        // Etapa 355: quanto falta pra chegar na verba do mês (ou quanto já passou)
                        const falta = l.monthly - l.nums.monthSpend;
                        return (
                          <div
                            className="mt-1 flex items-center gap-2"
                            title={`Gasto no mês (com hoje): ${fmtBRL(l.nums.monthSpend)} de ${fmtBRL(l.monthly)} · ${falta > 0.005 ? `faltam ${fmtBRL(falta)}` : falta < -0.005 ? `passou ${fmtBRL(-falta)} da meta` : "meta atingida"}`}
                          >
                            <div className="h-1.5 w-full max-w-[7rem] overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                              <div className={`h-full rounded-full ${falta < -0.005 ? "bg-amber-500" : "bg-blue-600 dark:bg-blue-400"}`} style={{ width: `${Math.round(Math.min(1, pctMes) * 100)}%` }} />
                            </div>
                            <span className="text-xs font-semibold">{Math.round(pctMes * 100)}%</span>
                            <span className="truncate text-xs text-zinc-500">
                              {falta > 0.005 ? `falta ${fmtBRL(falta)}` : falta < -0.005 ? `passou ${fmtBRL(-falta)}` : "meta atingida"}
                            </span>
                          </div>
                        );
                      })()
                    ) : l.monthly ? (
                      <div className="mt-0.5 text-xs text-zinc-500">verba do mês {fmtBRL(l.monthly)}</div>
                    ) : null}
                  </td>
                  <td className={`px-2 py-3 text-right font-semibold ${blur}`}>
                    {l.nums && leads != null ? new Intl.NumberFormat("pt-BR").format(Math.round(leads)) : <span className="text-xs font-normal text-zinc-400">—</span>}
                  </td>
                  <td className="px-2 py-3 text-center">
                    {isGestor ? (
                      <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap text-xs font-medium" title="Esta marcação volta a pendente à meia-noite em Brasília.">
                        <input
                          type="checkbox"
                          checked={otimizadoHoje(l)}
                          disabled={salvandoOtimizados.has(l.id)}
                          onChange={(e) => void marcarOtimizado(l, e.target.checked)}
                          aria-label={`Marcar ${l.name} como otimizado hoje`}
                          className="h-4 w-4 accent-emerald-600 disabled:opacity-50"
                        />
                        {salvandoOtimizados.has(l.id) ? "Salvando…" : otimizadoHoje(l) ? "Otimizado" : "Pendente"}
                      </label>
                    ) : (
                      <span className={`whitespace-nowrap text-xs font-semibold ${otimizadoHoje(l) ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-400"}`}>
                        {otimizadoHoje(l) ? "✓ Otimizado" : "Pendente"}
                      </span>
                    )}
                    {errosOtimizados[l.id] ? <div className="mt-1 max-w-32 text-[10px] leading-tight text-red-600 dark:text-red-400" title={errosOtimizados[l.id]}>Erro ao salvar</div> : null}
                  </td>
                  <td className={`px-2 py-3 ${blur}`}>
                    <Otimizacao
                      acts={activities ? (activities[l.id] ?? (activitiesFailed.includes(l.id) ? undefined : [])) : undefined}
                      failed={activitiesFailed.includes(l.id)}
                      now={now}
                    />
                  </td>
                  <td className="py-3 pr-4 pl-2 text-right whitespace-nowrap">
                    {(() => {
                      const fichaPay = pay?.[l.id];
                      const falta = pay ? pendenciasFicha(l, fichaPay?.type ?? null, fichaPay?.alertThreshold ?? null) : [];
                      const aberto = desc?.l.id === l.id;
                      return (
                        <button
                          onClick={() => setDesc((cur) => (cur?.l.id === l.id ? null : { l }))}
                          title={falta.length ? `Falta preencher: ${falta.join(", ")}` : "Ficha do cliente + descrição do Asana"}
                          aria-label={`Ficha de ${l.name}${falta.length ? " (com pendências)" : ""}`}
                          className={`relative h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                            aberto
                              ? "border-blue-500 bg-blue-600/10 text-blue-700 ring-2 ring-blue-500/40 dark:text-blue-300"
                              : "border-zinc-300 hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5"
                          }`}
                        >
                          Ficha
                          {falta.length ? (
                            <span className="absolute -top-1.5 -right-1.5 min-w-[1.1rem] rounded-full bg-red-600 px-1 text-[11px] leading-[1.1rem] font-bold text-white">{falta.length}</span>
                          ) : null}
                        </button>
                      );
                    })()}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-zinc-500">
                  {q.trim() ? `Nenhuma conta com "${q.trim()}".` : "Nenhuma conta pra esse responsável."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-4 py-3 text-xs text-zinc-500 dark:border-white/10">
          <span>{rows.length} conta{rows.length === 1 ? "" : "s"}{pagamento && Object.keys(pagamento).length ? " · linha vermelha = saldo baixo ou erro de pagamento" : ""}</span>
          <span className="hidden md:inline">Passe o mouse no título da coluna pra ver a regra das cores · número vermelho na Ficha = falta preencher</span>
        </div>
      </Card>

      {/* Dez/2026: ações em massa só aparecem quando há conta marcada, numa barra flutuante embaixo. */}
      {!isGestor && marcadas.size > 0 ? (
        <div className="sticky bottom-4 z-30 mx-auto flex w-fit items-center gap-3 rounded-xl bg-[#14294F] py-2 pr-2 pl-4 text-sm text-white shadow-2xl ring-1 ring-white/10">
          <span className="font-semibold">{marcadas.size} conta{marcadas.size === 1 ? "" : "s"} marcada{marcadas.size === 1 ? "" : "s"}</span>
          <button onClick={() => setAvisar(true)} className="h-9 rounded-lg bg-blue-400 px-4 font-semibold text-[#071225] hover:bg-blue-300">
            Avisar gestores
          </button>
          <button onClick={() => setMarcadas(new Set())} className="h-9 rounded-lg px-3 text-zinc-300 hover:bg-white/10 hover:text-white">
            Limpar
          </button>
        </div>
      ) : null}

      {avisar ? (
        <AvisarGestores
          linhas={rows.filter((x) => marcadas.has(x.l.id)).map((x) => ({ l: x.l, cpa: x.cpa, spend: x.spend, leads: x.leads }))}
          periodLabel={periodLabel}
          dataAt={dataAt}
          onClose={() => setAvisar(false)}
        />
      ) : null}
      {desc ? (
        <FichaLateral
          l={desc.l}
          readOnly={isGestor}
          onClose={() => setDesc(null)}
          onSaved={() => {
            void carregarPay();
            onClienteSalvo?.();
          }}
        />
      ) : null}
    </div>
  );
}
