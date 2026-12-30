"use client";

import { useEffect, useRef, useState } from "react";
import { Btn } from "./ui";

// Dez/2026: link externo pros gestores preencherem a adesão, sem login. Um link só, com todas as contas.
type G = { nome: string; final: string | null };
const ROTA = "/api/estrategia/adesao/link";
const PADRAO = "Preciso que você marque quais das suas contas vão aderir à promoção e se têm exame, com o valor. É só abrir o link, escolher o seu nome e tocar na resposta de cada loja, salva sozinho.";
const pedir = async (corpo?: Record<string, unknown>) => {
  const d = await fetch(ROTA, corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : { cache: "no-store" }).then((r) => r.json());
  if (d.error) throw new Error(d.error);
  return d;
};

export function LinkExterno({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [gestores, setGestores] = useState<G[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [enviados, setEnviados] = useState<string[]>([]);
  const [texto, setTexto] = useState(PADRAO);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [trocar, setTrocar] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    let vivo = true;
    pedir()
      .then((x) => {
        if (!vivo) return;
        setUrl(x.url);
        setGestores(x.gestores);
        setSel((x.gestores as G[]).filter((g) => g.final).map((g) => g.nome));
      })
      .catch((e: Error) => vivo && setErro(e.message));
    return () => { vivo = false; };
  }, []);

  async function fazer(f: () => Promise<void>) {
    setOcupado(true);
    setErro(null);
    try {
      await f();
    } catch (e) {
      setErro((e as Error).message);
    }
    setOcupado(false);
  }
  const copiar = () => fazer(async () => {
    await navigator.clipboard.writeText(url ?? "").catch(() => { throw new Error("Não deu pra copiar. Selecione o link e copie na mão."); });
    setCopiado(true);
  });
  const enviar = () => fazer(async () => {
    const x = await pedir({ acao: "enviar", gestores: vao, texto });
    setEnviados((e) => [...e, ...x.enviados]);
    if (x.erros.length) setErro(`Não saiu pra ${x.erros.join("; ")}`);
  });
  const novoLink = () => fazer(async () => {
    setUrl((await pedir({ acao: "trocar" })).url);
    setCopiado(false);
    setEnviados([]);
    setTrocar(false);
  });
  const vao = sel.filter((n) => !enviados.includes(n));

  return (
    <dialog ref={ref} onClose={onClose} aria-label="Link externo" className="m-auto w-[min(36rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 dark:border-white/10 dark:bg-[#0D1830] dark:text-zinc-100">
      <div className="flex max-h-[calc(100dvh-3rem)] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold">Link pros gestores preencherem</h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">Abre sem login com todas as contas; cada um escolhe o nome e marca as suas. Serve pras próximas campanhas. Quem tiver o link consegue ver e marcar.</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar" className="h-9 w-9 shrink-0 rounded-lg text-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5">✕</button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {erro ? <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</p> : null}
          {!url ? (erro ? null : <p className="text-sm text-zinc-500">Carregando…</p>) : (
            <>
              <div>
                <div className="flex gap-2">
                  <input readOnly value={url} aria-label="Link" onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm dark:border-white/10 dark:bg-[#14223F]" />
                  <Btn primary onClick={() => void copiar()} disabled={ocupado}>{copiado ? "Copiado ✓" : "Copiar link"}</Btn>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 hover:underline dark:text-blue-300">Abrir ↗</a>
                  {trocar ? (
                    <span className="flex flex-wrap items-center gap-2">O link atual para de abrir. <Btn small onClick={() => void novoLink()} disabled={ocupado}>Trocar mesmo</Btn><Btn small onClick={() => setTrocar(false)}>Cancelar</Btn></span>
                  ) : <button type="button" onClick={() => setTrocar(true)} className="text-zinc-600 hover:underline dark:text-zinc-400">Trocar link</button>}
                </div>
              </div>
              <div>
                <h3 className="text-sm font-semibold">Enviar no WhatsApp</h3>
                <div className="mt-1 flex flex-wrap gap-x-5">
                  {gestores.map((g) => (
                    <label key={g.nome} className="flex min-h-9 items-center gap-2 text-sm">
                      <input type="checkbox" className="h-4 w-4" checked={sel.includes(g.nome)} disabled={!g.final || ocupado || enviados.includes(g.nome)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, g.nome] : s.filter((n) => n !== g.nome)))} />
                      {g.nome} <span className="text-zinc-500 dark:text-zinc-400">{enviados.includes(g.nome) ? "enviado ✓" : g.final ? `final ${g.final}` : "sem WhatsApp"}</span>
                    </label>
                  ))}
                </div>
                <label className="mt-2 block text-sm">Mensagem <span className="text-zinc-600 dark:text-zinc-400">(começa com &quot;Oi, nome!&quot; e termina com o link)</span>
                  <textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000} className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 dark:border-white/10 dark:bg-[#14223F]" />
                </label>
                <div className="mt-2"><Btn primary onClick={() => void enviar()} disabled={ocupado || !vao.length}>{ocupado ? "Aguarde…" : vao.length ? `Enviar pra ${vao.join(", ")}` : "Enviar"}</Btn></div>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
