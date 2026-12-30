"use client";

import { useEffect, useRef, useState } from "react";
import type { ResultadoGestor } from "@/lib/estrategia/resultado-gestor";
import { Btn } from "./ui";

// Dez/2026: confere e envia o resultado do mês no WhatsApp de cada gestor. Só sai no clique em "Enviar".
type Item = { gestor: string; token: string; url: string; texto: string; numeroFinal: string | null; ultimoEnvio: string | null; completo: boolean; on: boolean; status?: string; ok?: boolean };

export function EnviarResultado({ itens: entrada, titulo, onClose }: { itens: Array<{ r: ResultadoGestor; completo: boolean }>; titulo: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [inicial] = useState(entrada); // o que foi aberto é o que vai

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    let vivo = true;
    fetch("/api/estrategia/performance/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "preparar", itens: inicial.map((x) => x.r) }) })
      .then((x) => x.json())
      .then((d) => {
        if (!vivo) return;
        if (d.error) throw new Error(d.error);
        setItens((d.itens as Item[]).map((x, i) => ({ ...x, completo: inicial[i].completo, on: inicial[i].completo && !!x.numeroFinal && !x.ultimoEnvio })));
      })
      .catch((e: Error) => vivo && setErro(e.message));
    return () => { vivo = false; };
  }, [inicial]);

  const mudar = (token: string, p: Partial<Item>) => setItens((l) => (l ?? []).map((x) => (x.token === token ? { ...x, ...p } : x)));
  const vao = (itens ?? []).filter((x) => x.on && !x.ok && x.numeroFinal);
  async function enviar() {
    if (!vao.length) return;
    setEnviando(true);
    setErro(null);
    try {
      const d = await fetch("/api/estrategia/performance/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "enviar", itens: vao.map(({ token, texto }) => ({ token, texto })) }) }).then((x) => x.json());
      if (d.error) throw new Error(d.error);
      for (const r of d.resultados as Array<{ token: string; ok: boolean; erro?: string }>) mudar(r.token, { ok: r.ok, status: r.ok ? "Enviado ✓" : `Não saiu: ${r.erro}` });
    } catch (e) {
      setErro(`${(e as Error).message} Confira no WhatsApp se alguma mensagem saiu antes de tentar de novo.`);
    }
    setEnviando(false);
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-label="Enviar resultado pros gestores" className="m-auto max-h-[calc(100dvh-2rem)] w-[min(44rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 dark:border-white/10 dark:bg-[#0D1830] dark:text-zinc-100">
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
          <h2 className="font-display text-lg font-bold">Enviar resultado de {titulo}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar" className="h-9 w-9 rounded-lg text-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5">✕</button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          {erro ? <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</p> : null}
          {!itens && !erro ? <p className="text-sm text-zinc-600 dark:text-zinc-400">Montando as mensagens e os links…</p> : null}
          {(itens ?? []).map((x) => (
            <div key={x.token}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-h-9 items-center gap-2 font-semibold">
                  <input type="checkbox" checked={x.on} disabled={!x.numeroFinal || x.ok || enviando} onChange={(e) => mudar(x.token, { on: e.target.checked })} className="h-4 w-4" />
                  {x.gestor}
                  {x.numeroFinal ? <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">WhatsApp final {x.numeroFinal}</span> : null}
                </label>
                <a href={x.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">Ver a página ↗</a>
              </div>
              {!x.numeroFinal ? <p className="text-sm text-red-700 dark:text-red-300">Sem WhatsApp. Cadastre em Configurações, Gestores.</p> : null}
              {!x.completo ? <p className="text-sm text-amber-700 dark:text-amber-300">Avaliação incompleta: falta dar nota em algum critério.</p> : null}
              {x.ultimoEnvio && !x.ok ? <p className="text-sm text-amber-700 dark:text-amber-300">Já recebeu este mês em {new Date(x.ultimoEnvio).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}. Marque só se quiser mandar de novo.</p> : null}
              <textarea aria-label={`Mensagem pra ${x.gestor}`} value={x.texto} disabled={x.ok || enviando} onChange={(e) => mudar(x.token, { texto: e.target.value })} rows={13} className="mt-1 w-full resize-y rounded-lg border border-zinc-300 bg-white p-3 text-sm leading-relaxed disabled:opacity-70 dark:border-white/10 dark:bg-[#14223F]" />
              {x.status ? <p role="status" className={`text-sm font-medium ${x.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>{x.status}</p> : null}
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-200 p-3 dark:border-white/10">
          <Btn onClick={() => ref.current?.close()}>Fechar</Btn>
          <Btn primary onClick={() => void enviar()} disabled={enviando || !vao.length}>{enviando ? "Enviando…" : vao.length ? `Enviar pra ${vao.map((x) => x.gestor).join(", ")}` : "Enviar"}</Btn>
        </div>
      </div>
    </dialog>
  );
}
