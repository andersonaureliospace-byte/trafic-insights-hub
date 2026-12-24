"use client";

import { useEffect, useRef, useState } from "react";
import { AVISOS_EQUIPE_KEY, lerPausa, situacaoPausa, type PausaAvisos } from "@/lib/estrategia/avisos-equipe";
import { feriadoEm } from "@/lib/estrategia/feriados";
import { Btn } from "./ui";

// Dez/2026 (24/12): botão do topo que pausa os avisos automáticos do grupo e dos gestores, com data pra voltar sozinho.
const p2 = (n: number) => String(n).padStart(2, "0");
const paraCampo = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const curto = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
// Sugestão de volta: próximo dia útil (sem feriado) às 08h
function proximoUtil(): Date {
  const d = new Date();
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6 || feriadoEm(paraCampo(d).slice(0, 10)));
  d.setHours(8, 0, 0, 0);
  return d;
}

export function PausaAvisosBotao() {
  const [pausa, setPausa] = useState<PausaAvisos | null>(null);
  const [lido, setLido] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const [agendar, setAgendar] = useState(false);
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [semData, setSemData] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [agora, setAgora] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  async function ler() {
    try {
      const d = await fetch(`/api/estrategia/prefs?key=${AVISOS_EQUIPE_KEY}`, { cache: "no-store" }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setPausa(lerPausa(d.value));
      setLido(true);
      setErro(null);
    } catch (e) {
      setErro(`Não consegui ler a situação: ${(e as Error).message}`);
    }
    setAgora(Date.now());
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lê a situação ao abrir o Hub
    void ler();
    const t = setInterval(() => setAgora(Date.now()), 30_000); // o botão muda sozinho quando chega a hora
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const sit = situacaoPausa(pausa, agora);

  function abrir() {
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, right: window.innerWidth < 640 ? 8 : Math.max(8, window.innerWidth - r.right - 120) });
    if (!aberto) {
      setAgendar(false);
      setSemData(false);
      setDe(paraCampo(new Date(Date.now() + 3600_000)));
      setAte(paraCampo(proximoUtil()));
      void ler();
    }
    setAberto((v) => !v);
  }
  async function gravar(v: PausaAvisos | null) {
    setOcupado(true);
    setErro(null);
    try {
      const d = await fetch("/api/estrategia/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: AVISOS_EQUIPE_KEY, value: v }) }).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setPausa(v);
      setAgora(Date.now());
    } catch (e) {
      setErro((e as Error).message);
    }
    setOcupado(false);
  }
  function pausar() {
    const ini = agendar ? new Date(de) : new Date();
    const fim = semData ? null : new Date(ate);
    if (Number.isNaN(ini.getTime())) return setErro("Escolha quando a pausa começa.");
    if (fim && Number.isNaN(fim.getTime())) return setErro("Escolha a data da volta.");
    if (fim && fim.getTime() <= Math.max(ini.getTime(), Date.now())) return setErro("A volta precisa ser depois do início.");
    void gravar({ de: ini.toISOString(), ate: fim ? fim.toISOString() : null });
  }

  const campo = "mt-1 h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-sm font-normal dark:border-white/10 dark:bg-[#14223F] dark:[color-scheme:dark]";
  const rotulo = sit === "pausados" ? `Avisos pausados${pausa?.ate ? ` até ${curto(pausa.ate)}` : ""}` : sit === "agendada" && pausa ? `Pausa em ${curto(pausa.de)}` : "";
  return (
    <div ref={ref}>
      <button
        ref={btn}
        onClick={abrir}
        aria-expanded={aberto}
        aria-label={rotulo || "Pausar avisos do grupo e dos gestores"}
        title={rotulo || "Pausar avisos do grupo e dos gestores"}
        className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium whitespace-nowrap ${
          sit === "ativos" ? "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-white" : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
        }`}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5z" />
          <path d="M10.5 9v5M14 9v5" />
        </svg>
        {rotulo ? <span className="hidden xl:inline">{rotulo}</span> : null}
      </button>
      {aberto ? (
        <div style={pos} className="fixed z-50 w-[min(21rem,calc(100vw-1rem))] rounded-xl border border-zinc-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#0D1830]" role="dialog" aria-label="Avisos do grupo e dos gestores">
          <h2 className="text-sm font-semibold">Avisos do grupo e dos gestores</h2>
          {!lido ? (
            <p className="mt-2 text-sm text-zinc-500">{erro ?? "Carregando…"}</p>
          ) : sit !== "ativos" && pausa ? (
            <>
              <p className="mt-2 text-sm">
                {sit === "pausados" ? "Pausados agora." : `A pausa começa ${quando(pausa.de)}.`} {pausa.ate ? <>Voltam sozinhos <b>{quando(pausa.ate)}</b>.</> : "Sem data: só voltam quando você ativar."}
              </p>
              <div className="mt-3"><Btn primary disabled={ocupado} onClick={() => void gravar(null)}>{sit === "pausados" ? "Ativar agora" : "Cancelar a pausa"}</Btn></div>
            </>
          ) : (
            <>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">As automações seguem rodando. O que for encontrado na pausa não é enviado depois.</p>
              <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={agendar} onChange={(e) => setAgendar(e.target.checked)} /> Agendar o início</label>
              {agendar ? <label className="mt-2 block text-sm font-medium">Começa em<input type="datetime-local" value={de} onChange={(e) => setDe(e.target.value)} className={campo} /></label> : null}
              {semData ? null : <label className="mt-3 block text-sm font-medium">Volta sozinho em<input type="datetime-local" value={ate} onChange={(e) => setAte(e.target.value)} className={campo} /></label>}
              <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={semData} onChange={(e) => setSemData(e.target.checked)} /> Sem data, eu ativo depois</label>
              <div className="mt-3"><Btn primary disabled={ocupado} onClick={pausar}>{ocupado ? "Salvando…" : agendar ? "Agendar pausa" : "Pausar agora"}</Btn></div>
            </>
          )}
          {lido && erro ? <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{erro}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
