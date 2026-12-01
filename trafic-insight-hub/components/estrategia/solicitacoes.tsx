"use client";

import Link from "next/link";
import { IconBell } from "@/components/estrategia/icons";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ETAPAS,
  ETAPA_BY_ID,
  TIPOS,
  TIPO_BY_ID,
  atrasada,
  avisosDe,
  fmtTempo,
  proximaEtapa,
  type Aviso,
  type EtapaSolicitacao,
  type Lembrete,
  type Solicitacao,
  type TipoSolicitacao,
} from "@/lib/estrategia/solicitacoes";

// Etapa 377: Solicitações dos clientes e Lembretes. Uma busca só (na casca do Hub), compartilhada pelo sino de avisos,
// pelas abas Solicitações / Lembretes e pelo atalho de cada cliente no Acompanhamento. Atualiza sozinho a cada 2 min.
const POLL_MS = 2 * 60_000;

interface Ctx {
  enabled: boolean;
  solicitacoes: Solicitacao[];
  lembretes: Lembrete[];
  error: string | null;
  loaded: boolean;
  avisos: Aviso[];
  now: number; // hora da última busca (ms) — base do "há X horas" e dos atrasos
  reload: () => Promise<void>;
  criarSolicitacao: (c: { id: string | null; name: string }, tipo: TipoSolicitacao) => Promise<void>;
  mudarEtapa: (id: string, etapa: EtapaSolicitacao) => Promise<void>;
  apagarSolicitacao: (id: string) => Promise<void>;
  criarLembrete: (c: { id: string | null; name: string }, observacao: string, data: string) => Promise<void>;
  editarLembrete: (id: string, patch: { concluido?: boolean; data_prevista?: string; observacao?: string }) => Promise<void>;
  apagarLembrete: (id: string) => Promise<void>;
}

const noop = async () => {};
const SolCtx = createContext<Ctx>({
  enabled: false,
  solicitacoes: [],
  lembretes: [],
  error: null,
  loaded: false,
  avisos: [],
  now: 0,
  reload: noop,
  criarSolicitacao: noop,
  mudarEtapa: noop,
  apagarSolicitacao: noop,
  criarLembrete: noop,
  editarLembrete: noop,
  apagarLembrete: noop,
});
export const useSolicitacoes = () => useContext(SolCtx);

async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok || j.error) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}

export function SolicitacoesProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [solicitacoes, setSols] = useState<Solicitacao[]>([]);
  const [lembretes, setLems] = useState<Lembrete[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const [s, l] = await Promise.all([
        api<{ solicitacoes: Solicitacao[] }>("/api/estrategia/solicitacoes"),
        api<{ lembretes: Lembrete[] }>("/api/estrategia/lembretes"),
      ]);
      setSols(s.solicitacoes ?? []);
      setLems(l.lembretes ?? []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
      setNow(new Date());
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca inicial no servidor
    void reload();
    const t = window.setInterval(() => void reload(), POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled, reload]);

  const criarSolicitacao = useCallback(async (c: { id: string | null; name: string }, tipo: TipoSolicitacao) => {
    const { solicitacao } = await api<{ solicitacao: Solicitacao }>("/api/estrategia/solicitacoes", "POST", { ad_account_id: c.id, client_name: c.name, tipo });
    setSols((cur) => [...cur, solicitacao]);
  }, []);
  const mudarEtapa = useCallback(async (id: string, etapa: EtapaSolicitacao) => {
    const { solicitacao } = await api<{ solicitacao: Solicitacao }>("/api/estrategia/solicitacoes", "PATCH", { id, etapa });
    setSols((cur) => cur.map((s) => (s.id === id ? solicitacao : s)));
  }, []);
  const apagarSolicitacao = useCallback(async (id: string) => {
    await api(`/api/estrategia/solicitacoes?id=${encodeURIComponent(id)}`, "DELETE");
    setSols((cur) => cur.filter((s) => s.id !== id));
  }, []);
  const criarLembrete = useCallback(async (c: { id: string | null; name: string }, observacao: string, data: string) => {
    const { lembrete } = await api<{ lembrete: Lembrete }>("/api/estrategia/lembretes", "POST", { ad_account_id: c.id, client_name: c.name, observacao, data_prevista: data });
    setLems((cur) => [...cur, lembrete]);
  }, []);
  const editarLembrete = useCallback(async (id: string, patch: { concluido?: boolean; data_prevista?: string; observacao?: string }) => {
    const { lembrete } = await api<{ lembrete: Lembrete }>("/api/estrategia/lembretes", "PATCH", { id, ...patch });
    setLems((cur) => cur.map((l) => (l.id === id ? lembrete : l)));
  }, []);
  const apagarLembrete = useCallback(async (id: string) => {
    await api(`/api/estrategia/lembretes?id=${encodeURIComponent(id)}`, "DELETE");
    setLems((cur) => cur.filter((l) => l.id !== id));
  }, []);

  const avisos = useMemo(() => avisosDe(solicitacoes, lembretes, now), [solicitacoes, lembretes, now]);

  const value = useMemo(
    () => ({ enabled, solicitacoes, lembretes, error, loaded, avisos, now: now.getTime(), reload, criarSolicitacao, mudarEtapa, apagarSolicitacao, criarLembrete, editarLembrete, apagarLembrete }),
    [enabled, solicitacoes, lembretes, error, loaded, avisos, now, reload, criarSolicitacao, mudarEtapa, apagarSolicitacao, criarLembrete, editarLembrete, apagarLembrete],
  );
  return <SolCtx.Provider value={value}>{children}</SolCtx.Provider>;
}

// Fecha um popup ao clicar fora / apertar Esc.
function useFora(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, close]);
  return ref;
}

// ---------- Sino de avisos (topo do Hub) ----------

export function SinoAvisos() {
  const { enabled, avisos } = useSolicitacoes();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useFora(open, close);
  if (!enabled) return null;
  const n = avisos.length;
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={n ? `${n} aviso${n > 1 ? "s" : ""}` : "Sem avisos"}
        aria-label={n ? `Avisos: ${n}` : "Avisos"}
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-white ${n ? "text-zinc-700 dark:text-zinc-200" : ""}`}
      >
        <IconBell />
        {n ? (
          <span className="absolute top-0.5 right-0.5 min-w-[1.1rem] rounded-full bg-red-600 px-1 text-[11px] leading-[1.1rem] font-bold text-white">
            {n > 99 ? "99+" : n}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-1 w-[22rem] max-w-[90vw] overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-white/10 dark:bg-[#0D1830]">
          <div className="border-b border-zinc-200 px-3 py-2 text-sm font-semibold dark:border-white/10">Avisos</div>
          {n === 0 ? (
            <p className="px-3 py-4 text-sm text-zinc-500">Nada vencido. 👌</p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-zinc-100 overflow-y-auto dark:divide-white/5">
              {avisos.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} onClick={close} className="block px-3 py-2 hover:bg-zinc-50 dark:hover:bg-white/5">
                    <div className="truncate text-sm font-medium">{a.titulo}</div>
                    <div className={`text-xs ${a.kind === "lembrete" ? "text-blue-600 dark:text-blue-400" : "text-red-600 dark:text-red-400"}`}>{a.detalhe}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-between border-t border-zinc-200 px-3 py-2 text-xs dark:border-white/10">
            <Link href="/estrategia/solicitacoes" onClick={close} className="text-blue-600 hover:underline dark:text-blue-400">Solicitações</Link>
            <Link href="/estrategia/lembretes" onClick={close} className="text-blue-600 hover:underline dark:text-blue-400">Lembretes</Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------- Atalho por cliente (linha do Acompanhamento) ----------

export function SolicitacaoRapida({ clienteId, clienteNome }: { clienteId: string; clienteNome: string }) {
  const { enabled, solicitacoes, now, criarSolicitacao, mudarEtapa } = useSolicitacoes();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const close = useCallback(() => setOpen(false), []);
  const ref = useFora(open, close);
  const id = clienteId.replace(/^act_/, "");
  const abertas = useMemo(
    () => solicitacoes.filter((s) => s.etapa !== "enviado" && (s.ad_account_id === id || (!s.ad_account_id && s.client_name === clienteNome))),
    [solicitacoes, id, clienteNome],
  );
  if (!enabled) return null;
  const temPendente = abertas.some((s) => s.etapa === "pendente");
  const temAtraso = abertas.some((s) => atrasada(s, now));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErro(null);
    try {
      await fn();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={ref} className="relative inline-flex shrink-0">
      <button
        onClick={() => setOpen((v) => !v)}
        title={abertas.length ? `${abertas.length} solicitação(ões) em aberto` : "Nova solicitação (arte, vídeo, copy)"}
        className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-semibold transition-colors ${
          abertas.length
            ? temAtraso
              ? "animate-pulse bg-red-600 text-white"
              : temPendente
                ? "bg-red-600/15 text-red-700 ring-1 ring-red-600/40 dark:text-red-300"
                : "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/40 dark:text-amber-300"
            : `text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:opacity-100 dark:hover:bg-white/5 dark:hover:text-white ${open ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`
        }`}
      >
        {abertas.length ? (
          <>
            {abertas.map((s) => TIPO_BY_ID[s.tipo]?.emoji).join("")} {temPendente ? "🔴" : "🟡"} {abertas.length}
          </>
        ) : (
          "＋ solicitação"
        )}
      </button>
      {open ? (
        <div className="absolute top-7 left-0 z-40 w-72 rounded-xl border border-zinc-200 bg-white p-2 shadow-xl dark:border-white/10 dark:bg-[#0D1830]">
          <div className="mb-1 truncate px-1 text-xs font-semibold text-zinc-500">{clienteNome}</div>
          <div className="grid grid-cols-3 gap-1">
            {TIPOS.map((t) => (
              <button
                key={t.id}
                disabled={busy}
                onClick={() => void run(() => criarSolicitacao({ id, name: clienteNome }, t.id))}
                className="flex flex-col items-center rounded-lg border border-zinc-200 px-1 py-2 text-xs hover:bg-zinc-50 disabled:opacity-50 dark:border-white/10 dark:hover:bg-white/5"
              >
                <span className="text-lg">{t.emoji}</span>
                {t.id === "arte" ? "Arte" : t.id === "video" ? "Vídeo" : "Copy"}
              </button>
            ))}
          </div>
          {abertas.length ? (
            <ul className="mt-2 space-y-1 border-t border-zinc-200 pt-2 dark:border-white/10">
              {abertas.map((s) => {
                const prox = proximaEtapa(s.etapa);
                return (
                  <li key={s.id} className="flex items-center gap-1 text-xs">
                    <span className="min-w-0 flex-1 truncate">
                      {TIPO_BY_ID[s.tipo]?.emoji} {ETAPA_BY_ID[s.etapa].emoji} {ETAPA_BY_ID[s.etapa].label}
                      <span className="text-zinc-500"> · {fmtTempo(now - new Date(s.etapa_at).getTime())}</span>
                    </span>
                    {prox ? (
                      <button
                        disabled={busy}
                        onClick={() => void run(() => mudarEtapa(s.id, prox))}
                        className="shrink-0 rounded-md bg-blue-600 px-1.5 py-0.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {ETAPA_BY_ID[prox].emoji} {ETAPA_BY_ID[prox].label}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {erro ? <p className="mt-1 text-xs text-red-600">{erro}</p> : null}
          <Link href="/estrategia/solicitacoes" className="mt-2 block text-right text-xs text-blue-600 hover:underline dark:text-blue-400">Ver todas →</Link>
        </div>
      ) : null}
    </div>
  );
}

export { ETAPAS, TIPOS };
