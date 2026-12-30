"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nomeDePropria, type ContaAdesao } from "@/lib/estrategia/adesao";
import { Btn } from "./ui";

// Dez/2026: diz quais contas são lojas próprias. O "- P" no fim do nome já marca sozinho; aqui dá pra corrigir.
const flat = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function LojasProprias({ contas, onClose, onSalvar }: { contas: ContaAdesao[]; onClose: () => void; onSalvar: (m: Record<string, boolean>) => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mudancas, setMudancas] = useState<Record<string, boolean>>({});
  const [busca, setBusca] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const ordem = useMemo(() => [...contas].sort((a, b) => Number(b.propria) - Number(a.propria) || a.nome.localeCompare(b.nome, "pt-BR")), [contas]);
  const vale = (c: ContaAdesao) => mudancas[c.id] ?? c.propria;
  const mudou = contas.filter((c) => vale(c) !== c.propria);
  const total = contas.filter(vale).length;
  const vis = ordem.filter((c) => flat(c.nome).includes(flat(busca.trim())));

  async function salvar() {
    setSalvando(true);
    setErro(null);
    try {
      await onSalvar(Object.fromEntries(mudou.map((c) => [c.id, vale(c)])));
      ref.current?.close();
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-label="Lojas próprias" className="m-auto w-[min(32rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 dark:border-white/10 dark:bg-[#0D1830] dark:text-zinc-100">
      <div className="flex max-h-[calc(100dvh-3rem)] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold">Lojas próprias <span className="font-sans text-sm font-normal text-zinc-500 tabular-nums dark:text-zinc-400">{total}</span></h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">Entram como aderidas a todas as promoções, em toda campanha, sem receber a pergunta. Nome terminado em &quot;- P&quot; já vem marcado.</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar" className="h-9 w-9 shrink-0 rounded-lg text-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5">✕</button>
        </div>
        <div className="px-5 pt-3">
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar conta" aria-label="Pesquisar conta" className="h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-white/10 dark:bg-[#14223F]" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {vis.map((c) => (
            <label key={c.id} className="flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
              <input type="checkbox" checked={vale(c)} disabled={salvando} onChange={(e) => setMudancas((m) => ({ ...m, [c.id]: e.target.checked }))} className="h-4 w-4" />
              <span className="min-w-0 flex-1 truncate">{c.nome}</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">{vale(c) === nomeDePropria(c.nome) ? (vale(c) ? "pelo nome" : "") : "marcado à mão"}</span>
            </label>
          ))}
          {vis.length === 0 ? <p className="p-6 text-center text-sm text-zinc-500">Nenhuma conta com esse nome.</p> : null}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3 dark:border-white/10">
          {erro ? <p role="alert" className="mr-auto text-sm text-red-600 dark:text-red-400">{erro}</p> : null}
          <Btn onClick={() => ref.current?.close()}>Cancelar</Btn>
          <Btn primary onClick={() => void salvar()} disabled={salvando || !mudou.length}>{salvando ? "Salvando…" : "Salvar"}</Btn>
        </div>
      </div>
    </dialog>
  );
}
