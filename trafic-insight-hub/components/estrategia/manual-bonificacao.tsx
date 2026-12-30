"use client";

import { useEffect, useRef } from "react";
import { CATEGORIAS, CRITERIA, ERROS, REGRAS, TOPS, type Criterion } from "@/lib/estrategia/bonificacao";
import { fmtInt } from "./ui";

// Dez/2026: menu com o Manual de Bonificação. Abre pelo botão do topo ou pelo "?" de cada critério, já no tópico certo.
// Aberto pelo "?" de um gestor, clicar num nível já escolhe a nota dele.
export type TopicoManual = Criterion | "erros" | "premiacao" | "categorias" | "regras";

const TOPICOS: Array<{ id: TopicoManual; label: string; lado: string }> = [
  ...CRITERIA.map((c) => ({ id: c.id, label: c.title, lado: `${c.weight} pts` })),
  { id: "erros", label: "Erros e descontos", lado: "" },
  { id: "premiacao", label: "Premiação mensal", lado: "" },
  { id: "categorias", label: "Categorias especiais", lado: "" },
  { id: "regras", label: "Regras gerais", lado: "" },
];
const total = [...TOPS, ...CATEGORIAS].reduce((a, x) => a + x.valor, 0);
const linha = "flex items-center justify-between gap-4 rounded-lg border border-zinc-200 px-3 py-2.5 dark:border-white/10";

export function AjudaCriterio({ sobre, onClick }: { sobre: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Ver no manual: ${sobre}`} title="Ver no manual" className="-my-1 grid h-6 w-6 shrink-0 place-items-center rounded-full text-blue-700 hover:bg-blue-500/10 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-300">
      <span aria-hidden="true" className="grid h-4 w-4 place-items-center rounded-full border border-current text-[11px] leading-none font-bold">?</span>
    </button>
  );
}

export function ManualBonificacao({ topico, onTopico, onClose, gestor, notas, onNota }: {
  topico: TopicoManual;
  onTopico: (t: TopicoManual) => void;
  onClose: () => void;
  gestor?: string | null;
  notas?: Partial<Record<Criterion, number>>;
  onNota?: (c: Criterion, pontos: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal(); // o navegador cuida do Esc e do foco
  }, []);
  const c = CRITERIA.find((x) => x.id === topico);
  const escolhe = !!(c && c.id !== "carteira" && gestor && onNota);
  const lista = (itens: string[]) => (
    <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-700 dark:text-zinc-300">{itens.map((t) => <li key={t}>{t}</li>)}</ul>
  );

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      aria-label="Manual de bonificação"
      className="m-auto h-[min(38rem,calc(100dvh-2rem))] w-[min(56rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 dark:border-white/10 dark:bg-[#0D1830] dark:text-zinc-100"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
          <h2 className="font-display text-lg font-bold">Manual de bonificação</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar" className="h-9 w-9 rounded-lg text-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5">✕</button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav aria-label="Tópicos do manual" className="flex shrink-0 gap-1 overflow-x-auto border-b border-zinc-200 p-2 md:w-72 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-r md:border-b-0 dark:border-white/10">
            {TOPICOS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onTopico(t.id)}
                aria-current={t.id === topico ? "true" : undefined}
                className={`flex min-h-9 shrink-0 items-center justify-between gap-3 rounded-lg px-3 text-left text-sm whitespace-nowrap ${t.id === topico ? "bg-blue-600 font-semibold text-white" : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5"}`}
              >
                {t.label}
                {t.lado ? <span className={`text-xs tabular-nums ${t.id === topico ? "text-white" : "text-zinc-500 dark:text-zinc-400"}`}>{t.lado}</span> : null}
              </button>
            ))}
          </nav>
          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-4 md:p-5">
            {c ? (
              <>
                <div>
                  <h3 className="text-base font-semibold">{c.title}, até {c.weight} pontos</h3>
                  {gestor ? <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">{escolhe ? `Clique no nível pra dar a nota de ${gestor}.` : `Nota de ${gestor}: calculada sozinha pelo percentual de contas na meta.`}</p> : null}
                </div>
                <div>
                  <h4 className="mb-1.5 text-sm font-semibold">O que avaliar</h4>
                  {lista(c.criterios)}
                </div>
                <div>
                  <h4 className="mb-1.5 text-sm font-semibold">Pontuação</h4>
                  <div className="space-y-1.5 text-sm">
                    {c.options.map((o) => {
                      const on = !!gestor && notas?.[c.id] === o.points;
                      const cls = `${linha} w-full text-left ${on ? "!border-blue-500 bg-blue-500/10" : ""}`;
                      const miolo = <><span>{o.label}{on ? <span className="ml-2 text-xs font-semibold text-blue-700 dark:text-blue-300">nota atual</span> : null}</span><b className="tabular-nums">{o.points} pontos</b></>;
                      return escolhe ? (
                        <button key={o.points} type="button" aria-pressed={on} onClick={() => onNota?.(c.id, o.points)} className={`${cls} hover:border-blue-500 focus-visible:outline-2 focus-visible:outline-blue-500`}>{miolo}</button>
                      ) : <div key={o.points} className={cls}>{miolo}</div>;
                    })}
                  </div>
                </div>
              </>
            ) : topico === "erros" ? (
              <>
                <p className="text-sm text-zinc-700 dark:text-zinc-300">Cada erro desconta da pontuação do Ranking Geral, conforme a gravidade.</p>
                {ERROS.map((e) => (
                  <div key={e.id}>
                    <h3 className="mb-1.5 flex items-baseline justify-between gap-3 text-sm font-semibold">{e.label}<span className="text-red-600 dark:text-red-400">{e.desconto}</span></h3>
                    {lista(e.exemplos)}
                  </div>
                ))}
              </>
            ) : topico === "premiacao" ? (
              <>
                <h3 className="text-base font-semibold">Premiação mensal</h3>
                <div className="space-y-1.5 text-sm">
                  {[...TOPS, ...CATEGORIAS].map((x) => <div key={x.label} className={linha}><span>{x.label}</span><b className="tabular-nums">R$ {fmtInt(x.valor)}</b></div>)}
                  <div className={`${linha} bg-zinc-100 font-semibold dark:bg-white/5`}><span>Total por mês</span><b className="tabular-nums">R$ {fmtInt(total)}</b></div>
                </div>
              </>
            ) : topico === "categorias" ? (
              <>
                <h3 className="text-base font-semibold">Categorias especiais</h3>
                {CATEGORIAS.map((x) => (
                  <div key={x.label}>
                    <h4 className="flex items-baseline justify-between gap-3 text-sm font-semibold">{x.label}<span className="tabular-nums">R$ {fmtInt(x.valor)}</span></h4>
                    <p className="mt-1 max-w-prose text-sm text-zinc-700 dark:text-zinc-300">{x.texto}</p>
                  </div>
                ))}
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold">Regras gerais</h3>
                {lista(REGRAS)}
              </>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
