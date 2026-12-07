"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Acompanhamento } from "@/components/estrategia/acompanhamento";
import { CardsContas, contarTendencias, type FiltroTendencia } from "@/components/estrategia/cards-contas";
import { useSolicitacoes } from "@/components/estrategia/solicitacoes";
import { hojeSP, lembreteVencido } from "@/lib/estrategia/solicitacoes";
import { contarFeedbacksPendentes, type FeedbackBoardResumo } from "@/lib/estrategia/feedback-pendentes";
import { AlertasQuadro, alertasDe, naGeladeira, useGeladeira } from "@/components/estrategia/alertas-quadro";
import type { AlertasServer } from "@/components/estrategia/alertas";
import { matchesResp, readCache, useCarteira, writeCache } from "@/components/estrategia/use-carteira";
import { Btn, hhmm } from "@/components/estrategia/ui";

// Etapa 238: Hub estratégico → Acompanhamento. Abas: Contas (o quadro), Ontem × hoje e Alertas (Etapa 341).
// Os Alertas saíram daqui e foram pra Configurações → Alertas; a aba "Sensíveis e críticas" virou o filtro "Só sensíveis".
const SENS_KEY = "estr_so_sensiveis";

// Atualização automática do quadro e aviso de números velhos (nov/2026).
const AUTO_REFRESH_MS = 30 * 60_000; // em horário comercial, atualiza sozinho a cada 30 min
const STALE_AVISO_MS = 60 * 60_000; // mais de 1 hora sem atualizar = faixa de aviso no topo
function fmtIdade(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;
  const d = Math.floor(h / 24);
  return `${d} dia${d > 1 ? "s" : ""}`;
}

export default function TrafegoPage() {
  const { ui, role } = useEstr();
  const isGestor = role === "gestor"; // Etapa 352: gestor — sem a aba Alertas (nem a busca de saldo/pagamento)
  const { linhas, loading, error, at, reload, refreshFicha } = useCarteira();
  const [tab, setTab] = useState<"acomp" | "graficos" | "alertas">("acomp");
  const [filtroTend, setFiltroTend] = useState<FiltroTendencia>("todos"); // cartão Tendências abre a aba já em "Piorando"
  // Contas sensíveis (marcadas na ficha do cliente) e o filtro "Só sensíveis", lembrado neste navegador.
  const [sens, setSens] = useState<Record<string, boolean>>({});
  const [soSens, setSoSens] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- filtro lembrado neste navegador
      if (window.localStorage.getItem(SENS_KEY) === "1") setSoSens(true);
    } catch {
      /* sem armazenamento */
    }
    fetch("/api/estrategia/prefs?key=contas_sensiveis", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setSens(d?.value && typeof d.value === "object" ? (d.value as Record<string, boolean>) : {}))
      .catch(() => {});
  }, []);
  const trocarSoSens = (v: boolean) => {
    setSoSens(v);
    try {
      window.localStorage.setItem(SENS_KEY, v ? "1" : "0");
    } catch {
      /* só nesta sessão */
    }
  };
  const isSens = useCallback((id: string) => !!sens[id] || !!sens[id.replace(/^act_/, "")], [sens]);
  const visible = useMemo(() => (linhas ?? []).filter((l) => matchesResp(ui.resp, l.responsible)), [linhas, ui.resp]);
  const nSens = visible.filter((l) => isSens(l.id)).length;
  const linhasQuadro = useMemo(() => (soSens ? visible.filter((l) => isSens(l.id)) : visible), [soSens, visible, isSens]);

  // Saldo/pagamento (linha vermelha) e otimizações (coluna Otimização) vêm da mesma busca dos Alertas.
  const [srv, setSrv] = useState<AlertasServer | null>(null);
  const pagamento = useMemo(() => {
    const m: Record<string, string> = {};
    const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
    for (const b of srv?.balance ?? []) if (b.low && !b.handled) m[b.ad_account_id.replace(/^act_/, "")] = `Saldo baixo: ${brl(b.balance)}`;
    for (const p of srv?.payment ?? []) if (p.reason) m[p.ad_account_id.replace(/^act_/, "")] = `Pagamento: ${p.reason}`;
    return m;
  }, [srv]);

  const ids = useMemo(() => (linhas ?? []).map((l) => l.id).join(","), [linhas]);
  const [historico40, setHistorico40] = useState<{ feito: number; total: number } | null>(null);
  const [recalculando, setRecalculando] = useState(false);
  const [acaoResultado, setAcaoResultado] = useState<string | null>(null);

  async function puxarHistorico40() {
    const contas = [...new Set((linhas ?? []).map((l) => l.id))];
    if (!contas.length) return;
    setHistorico40({ feito: 0, total: contas.length });
    setAcaoResultado(null);
    const falhas: string[] = [];
    let atualizadas = 0;
    for (let i = 0; i < contas.length; i++) {
      const id = contas[i];
      setHistorico40({ feito: i, total: contas.length });
      try {
        const r = await fetch("/api/meta/resync-days", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountIds: [id], days: 40 }),
        });
        const d = (await r.json()) as { error?: string; out?: Array<{ error?: string }> };
        if (!r.ok || d.error || d.out?.[0]?.error) throw new Error(d.error ?? d.out?.[0]?.error ?? "Falha ao buscar histórico.");
        atualizadas++;
      } catch (e) {
        const nome = linhas?.find((l) => l.id === id)?.name ?? id;
        falhas.push(`${nome}: ${(e as Error).message}`);
      }
      setHistorico40({ feito: i + 1, total: contas.length });
    }
    setHistorico40(null);
    setAcaoResultado(`${atualizadas} conta(s) atualizadas com até 40 dias de histórico.${falhas.length ? ` Falhas: ${falhas.join(" · ")}` : ""}`);
    void reload(true);
  }

  async function recalcularPrioridades() {
    setRecalculando(true);
    setAcaoResultado(null);
    try {
      const r = await fetch("/api/alerts/bulk-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notify: false }),
      });
      const d = (await r.json()) as { error?: string; results?: Array<{ outcome: string }> };
      if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível recalcular as prioridades.");
      const atualizadas = d.results?.filter((x) => x.outcome === "updated").length ?? 0;
      const ignoradas = d.results?.filter((x) => x.outcome === "skipped").length ?? 0;
      setAcaoResultado(`Prioridades recalculadas: ${atualizadas} alterada(s), ${ignoradas} conta(s) sem dados ou sem meta para cálculo.`);
      void reload(true);
    } catch (e) {
      setAcaoResultado((e as Error).message);
    } finally {
      setRecalculando(false);
    }
  }
  const loadAlertas = useCallback(async (accountIds: string[]) => {
    try {
      const d = await fetch("/api/estrategia/alertas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountIds }),
      }).then((r) => r.json());
      if (d.error) return;
      setSrv(d as AlertasServer);
      writeCache("estr_alertas_v1", d);
    } catch {
      /* fica sem a linha vermelha até a próxima */
    }
  }, []);
  // Etapa 247/309: usa o que foi guardado hoje; buscar de novo só pelo "Atualizar alertas" (Configurações → Alertas).
  useEffect(() => {
    if (!ids) return; // Etapa 354: gestor também busca (linha vermelha de saldo/pagamento das contas dele)
    const c = readCache<AlertasServer>("estr_alertas_v1");
    if (c && new Date(c.at).toDateString() === new Date().toDateString()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- alertas guardados neste navegador
      setSrv(c.data);
      return;
    }
    void loadAlertas(ids.split(","));
  }, [ids, loadAlertas]);

  // Etapa 324: otimizações (quem mexeu na conta e quando) — junto do Atualizar e ao abrir Ontem × hoje.
  const loadOtim = useCallback(async (accountIds: string[], force = false) => {
    if (accountIds.length === 0) return;
    try {
      const d = await fetch("/api/estrategia/otimizacoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountIds, force }),
      }).then((r) => r.json());
      if (d.error) return;
      setSrv((cur0) => {
        // Etapa 352: gestor não busca os Alertas — a coluna Otimização nasce de um retrato vazio
        const cur: AlertasServer | null =
          cur0 ?? (isGestor ? { balance: [], payment: [], errors: [], location: [], activities: {}, activitiesFailed: [], warnings: [], at: new Date().toISOString() } : null);
        if (!cur) return cur;
        const next = { ...cur, activities: { ...cur.activities, ...(d.activities ?? {}) }, activitiesFailed: d.failed ?? [] };
        writeCache("estr_alertas_v1", next);
        return next;
      });
    } catch {
      /* fica com o que já tinha */
    }
  }, [isGestor]);

  // Etapa 350: force = clique no botão (número guardado de até 3 min); automático aceita até 15 min.
  function refresh(force = false) {
    void reload(force);
    if (ids) void loadOtim(ids.split(","), force);
    // Etapa 341: na aba Alertas, o saldo/pagamento/erros também entram no Atualizar
    if (tab === "alertas" && ids && !isGestor) void loadAlertas(ids.split(","));
  }

  // Etapa 341 → nov/2026: com a tela aberta e visível (qualquer aba), atualiza sozinha a cada 30 min, das 07h às 20h (Brasília).
  // Fora desse horário, ou se a aba ficou escondida, atualiza assim que voltar pra tela com os números de mais de 1 hora.
  // Custo: ~6 pedidos à Meta por conta a cada atualização (hoje + orçamento + otimização) — por conta de anúncio isso dá
  // ~12 por hora, bem longe do limite da Meta (que é por conta de anúncio).
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });
  const [agora, setAgora] = useState(() => Date.now());
  const ultimaTentativa = useRef(0); // se a Meta falhar, não fica tentando a cada minuto
  useEffect(() => {
    const check = () => {
      setAgora(Date.now());
      if (loading || document.visibilityState !== "visible") return;
      const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date())) % 24;
      const idade = at == null ? Infinity : Date.now() - at;
      const outroDia = at != null && new Date(at).toDateString() !== new Date().toDateString();
      const comercial = h >= 7 && h < 20;
      if (Date.now() - ultimaTentativa.current < 10 * 60_000) return;
      if (outroDia || idade >= (comercial ? AUTO_REFRESH_MS : STALE_AVISO_MS)) {
        ultimaTentativa.current = Date.now();
        refreshRef.current();
      }
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- relógio da tela + atualização automática
    check();
    const t = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
    };
  }, [at, loading]);
  const desatualizado = at != null && (agora - at >= STALE_AVISO_MS || new Date(at).toDateString() !== new Date(agora).toDateString());
  const geladeira = useGeladeira();
  const nAlertas = useMemo(
    () => visible.filter((l) => alertasDe(l, srv, undefined, at ?? 0).some((a) => !naGeladeira(geladeira.gel, l.id, a.key))).length,
    [visible, srv, at, geladeira.gel],
  );
  // Dez/2026: cartões de resumo no topo (situação da carteira em 2 segundos).
  // "Minhas pendências" (substituiu "Sem otimização há 3+ dias"): feedbacks pendentes + lembretes vencidos + solicitações abertas.
  const { solicitacoes, lembretes, now: solNow } = useSolicitacoes();
  const [fbBoard, setFbBoard] = useState<FeedbackBoardResumo | null>(null);
  useEffect(() => {
    if (isGestor) return; // gestor não tem Feedback / Lembretes / Solicitações
    const load = () =>
      fetch("/api/estrategia/feedback-board", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (!d?.error) setFbBoard(d as FeedbackBoardResumo);
        })
        .catch(() => {});
    void load();
    window.addEventListener("feedbacks:changed", load);
    return () => window.removeEventListener("feedbacks:changed", load);
  }, [isGestor, at]);
  const nFb = fbBoard ? contarFeedbacksPendentes(fbBoard, (c) => matchesResp(ui.resp, c.responsible)) : null;
  const hojeYmd = hojeSP(new Date(solNow));
  const nLem = lembretes.filter((l) => lembreteVencido(l, hojeYmd)).length;
  const nSol = solicitacoes.filter((x) => x.etapa !== "enviado").length;
  const nPend = (nFb ?? 0) + nLem + nSol;
  // "Tendências" (substituiu "Saldo ou pagamento"): quantas estão piorando — a mesma regra da aba Tendências.
  const tend = useMemo(() => contarTendencias(visible), [visible]);
  const abrirTendencias = (f: FiltroTendencia) => {
    setFiltroTend(f);
    if (tab !== "graficos" && !loading) {
      void reload();
      if (ids) void loadOtim(ids.split(","));
    }
    setTab("graficos");
  };
  const linkPend = "font-medium text-zinc-600 hover:text-blue-600 hover:underline dark:text-zinc-300 dark:hover:text-blue-400";
  const resumo: Array<{ label: string; valor: string; dica: ReactNode; cor: string; onClick?: () => void }> = [
    { label: "Contas na carteira", valor: String(visible.length), dica: ui.resp ? "no filtro de responsável" : "todas as contas exibidas", cor: "" },
    ...(isGestor
      ? []
      : [{ label: "Em alerta", valor: String(nAlertas), dica: "ver a aba Alertas", cor: nAlertas ? "text-red-600 dark:text-red-400" : "", onClick: () => setTab("alertas") }]),
    {
      label: "Tendências",
      valor: String(tend.piorando),
      dica: (
        <>
          <b className={tend.piorando ? "text-red-600 dark:text-red-400" : ""}>piorando</b> · {tend.melhorando} melhorando · {tend.estavel} estáveis
        </>
      ),
      cor: tend.piorando ? "text-red-600 dark:text-red-400" : "",
      onClick: () => abrirTendencias("piorando"),
    },
    ...(isGestor
      ? []
      : [
          {
            label: "Minhas pendências",
            valor: nFb == null ? "…" : String(nPend),
            dica: (
              <span className="flex flex-wrap gap-x-1.5">
                <Link href="/estrategia/feedback" className={linkPend}>{nFb ?? "…"} feedback{nFb === 1 ? "" : "s"}</Link>·
                <Link href="/estrategia/lembretes" className={linkPend}>{nLem} lembrete{nLem === 1 ? "" : "s"}</Link>·
                <Link href="/estrategia/solicitacoes" className={linkPend}>{nSol} solicitaç{nSol === 1 ? "ão" : "ões"}</Link>
              </span>
            ),
            cor: nPend ? "text-amber-600 dark:text-amber-400" : "",
          },
        ]),
  ];
  const atLabel = at
    ? new Date(at).toDateString() === new Date().toDateString()
      ? `atualizado às ${hhmm(at)}`
      : `atualizado em ${new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hhmm(at)} — clique em Atualizar`
    : "";

  return (
    <div className="flex flex-col">
      <PageHeader title="Acompanhamento" sub={atLabel ? `● ${atLabel.charAt(0).toUpperCase()}${atLabel.slice(1)} · atualiza sozinho a cada 30 min em horário comercial` : "Visão das contas da carteira"}>
        {!isGestor ? (
          <>
            <Btn onClick={() => void puxarHistorico40()} disabled={!!historico40 || loading || !linhas?.length}>
              {historico40 ? `Histórico ${historico40.feito}/${historico40.total}` : "Buscar histórico · 40 dias"}
            </Btn>
            <Btn onClick={() => void recalcularPrioridades()} disabled={recalculando || loading || !linhas?.length}>
              {recalculando ? "Recalculando…" : "Recalcular prioridades"}
            </Btn>
          </>
        ) : null}
        <Btn primary onClick={() => refresh(true)} disabled={loading}>
          {loading ? "Atualizando…" : "Atualizar"}
        </Btn>
      </PageHeader>

      {acaoResultado ? <div role="status" className="mx-4 mt-3 rounded-lg bg-blue-500/10 px-3 py-2 text-sm text-blue-800 lg:mx-6 dark:text-blue-200">{acaoResultado}</div> : null}

      {desatualizado && at != null ? (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 lg:mx-6 dark:text-amber-300">
          <span>
            <b>Números desatualizados</b> — última atualização {new Date(at).toDateString() === new Date(agora).toDateString() ? `às ${hhmm(at)}` : `em ${new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hhmm(at)}`}
            {" "}(há {fmtIdade(agora - at)}). O atrasado/adiantado e o CPA podem não bater com a Meta.
          </span>
          <Btn primary onClick={() => refresh(true)} disabled={loading}>
            {loading ? "Atualizando…" : "Atualizar agora"}
          </Btn>
        </div>
      ) : null}

      <section aria-label="Resumo" className={`grid grid-cols-2 gap-3 px-4 pb-4 lg:px-6 ${resumo.length === 4 ? "lg:grid-cols-4" : resumo.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}>
        {resumo.map((k) => {
          const corpo = (
            <>
              <div className="text-xs font-medium text-zinc-500">{k.label}</div>
              <div className={`mt-1 font-display text-3xl font-extrabold tabular-nums ${k.cor}`}>{k.valor}</div>
              <div className="mt-0.5 text-xs text-zinc-500">{k.dica}</div>
            </>
          );
          const cls = "rounded-2xl border border-zinc-200 bg-white px-4 py-3.5 text-left dark:border-white/10 dark:bg-[#0D1830]";
          return k.onClick ? (
            <button key={k.label} onClick={k.onClick} className={`${cls} transition-colors hover:border-blue-400 dark:hover:border-blue-400/60`}>
              {corpo}
            </button>
          ) : (
            <div key={k.label} className={cls}>{corpo}</div>
          );
        })}
      </section>

      <div className="px-4 lg:px-6">
        <div role="tablist" className="flex gap-1 border-b border-zinc-200 dark:border-white/10">
          {(
            [
              ["acomp", "Contas"],
              ["graficos", "Tendências"],
              ["alertas", "Alertas"],
            ] as const
          ).filter(([k]) => !(isGestor && k === "alertas")).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => {
                setTab(k);
                if (k === "graficos" && tab !== "graficos") setFiltroTend("todos");
                // Etapa 310: abrir "Ontem × hoje" já puxa as métricas de hoje
                if (k === "graficos" && tab !== "graficos" && !loading) {
                  void reload();
                  if (ids) void loadOtim(ids.split(","));
                }
              }}
              className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                tab === k ? "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300" : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              {label}
              {k === "alertas" && nAlertas > 0 ? (
                <span className="ml-1.5 rounded-full bg-red-500/15 px-1.5 text-xs font-bold text-red-700 tabular-nums dark:text-red-300">{nAlertas}</span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3 p-4 lg:p-6">
        {error ? <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">Erro ao carregar: {error}</div> : null}
        {linhas == null ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-white/10">
            Carregando as contas e os números do mês…
          </div>
        ) : tab === "acomp" ? (
          <Acompanhamento
            linhas={linhasQuadro}
            activities={srv?.activities ?? null}
            activitiesFailed={srv?.activitiesFailed ?? []}
            pagamento={pagamento}
            onClienteSalvo={() => void refreshFicha()}
            soSensiveis={soSens}
            onSoSensiveis={trocarSoSens}
            nSensiveis={nSens}
            dataAt={at}
          />
        ) : tab === "graficos" ? (
          <CardsContas key={filtroTend} filtroInicial={filtroTend} linhas={visible} isSens={isSens} loading={loading} activities={srv?.activities ?? null} />
        ) : (
          <AlertasQuadro linhas={visible} srv={srv} at={at} isSens={isSens} geladeira={geladeira} />
        )}
      </div>
    </div>
  );
}
