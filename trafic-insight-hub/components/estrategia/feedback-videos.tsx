"use client";

import { useEffect, useRef, useState } from "react";

interface VideoConversa {
  adId: string;
  name: string;
  conversations: number;
  costPerConversation: number;
  thumbnailUrl: string | null;
}

function dinheiro(value: number) {
  return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function quantidade(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

export function FeedbackVideos({ accountId }: { accountId: string }) {
  const [videos, setVideos] = useState<VideoConversa[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [linkErro, setLinkErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [copiando, setCopiando] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ video: VideoConversa; url: string | null; carregando: boolean; erro: string | null } | null>(null);
  const previewCache = useRef(new Map<string, string>());
  const previewRequest = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    previewCache.current.clear();
    void (async () => {
      try {
        const r = await fetch("/api/feedbacks/videos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ ad_account_id: accountId }),
        });
        const d = (await r.json().catch(() => ({}))) as { error?: string; videos?: VideoConversa[] };
        if (!r.ok || d.error) throw new Error(d.error ?? "Não foi possível buscar os vídeos.");
        if (!controller.signal.aborted) setVideos(d.videos ?? []);
      } catch (e) {
        if (!controller.signal.aborted) setErro((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setCarregando(false);
      }
    })();
    return () => controller.abort();
  }, [accountId]);

  async function buscarLink(video: VideoConversa): Promise<string> {
    const cached = previewCache.current.get(video.adId);
    if (cached) return cached;
    const r = await fetch("/api/feedbacks/videos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview", ad_account_id: accountId, ad_id: video.adId }),
    });
    const d = (await r.json().catch(() => ({}))) as { error?: string; url?: string };
    if (!r.ok || d.error || !d.url) throw new Error(d.error ?? "A Meta não disponibilizou o link da prévia.");
    previewCache.current.set(video.adId, d.url);
    return d.url;
  }

  async function abrirPreview(video: VideoConversa) {
    const requestId = ++previewRequest.current;
    setPreview({ video, url: null, carregando: true, erro: null });
    try {
      const url = await buscarLink(video);
      if (requestId === previewRequest.current) setPreview({ video, url, carregando: false, erro: null });
    } catch (e) {
      if (requestId === previewRequest.current) setPreview({ video, url: null, carregando: false, erro: (e as Error).message });
    }
  }

  async function copiarLink(video: VideoConversa) {
    setCopiando(video.adId);
    setLinkErro(null);
    setCopiado(null);
    try {
      const url = await buscarLink(video);
      await navigator.clipboard.writeText(url);
      setCopiado(video.adId);
    } catch (e) {
      setLinkErro(`${video.name}: ${(e as Error).message}`);
    } finally {
      setCopiando(null);
    }
  }

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        previewRequest.current++;
        setPreview(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-[#dce3ec] bg-white p-3 shadow-[0_3px_7px_rgba(15,23,42,0.12)] dark:border-white/10 dark:bg-[#0D1830]">
      <div>
        <h3 className="text-sm font-semibold text-[#1c3458] dark:text-white">Vídeos com conversas</h3>
        <p className="mt-0.5 text-xs text-zinc-500">Últimos 7 dias + hoje · mais conversas primeiro</p>
      </div>

      {carregando ? <p className="py-8 text-center text-sm text-zinc-500">Buscando vídeos…</p> : null}
      {erro ? <p role="alert" className="mt-3 rounded-md bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300">{erro}</p> : null}
      {linkErro ? <p role="alert" className="mt-2 rounded-md bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300">{linkErro}</p> : null}
      {!carregando && !erro && videos.length === 0 ? <p className="py-8 text-center text-sm text-zinc-500">Nenhum vídeo teve conversas nesse período.</p> : null}

      {!carregando && videos.length > 0 ? (
        <div className="mt-3 max-h-[16rem] space-y-2 overflow-y-auto pr-1">
          {videos.map((video) => (
            <article key={video.adId} className="flex min-w-0 gap-2 rounded-lg border border-zinc-200 p-2 dark:border-white/10 dark:bg-[#14223F]">
              <button
                type="button"
                onClick={() => void abrirPreview(video)}
                title={`Ver prévia de ${video.name}`}
                aria-label={`Ver prévia de ${video.name}`}
                className="relative h-16 w-16 shrink-0 overflow-hidden rounded-md bg-zinc-100 text-2xl dark:bg-white/5"
              >
                {video.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- miniatura temporária da Meta
                  <img src={video.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                ) : <span aria-hidden>▶</span>}
                <span className="absolute inset-0 flex items-center justify-center bg-black/20 text-white">▶</span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100" title={video.name}>{video.name}</p>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">{quantidade(video.conversations)} conversas</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-300">{dinheiro(video.costPerConversation)} por conversa</p>
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] font-medium">
                  <button type="button" onClick={() => void abrirPreview(video)} className="text-blue-700 hover:underline dark:text-blue-300">Ver prévia</button>
                  <button type="button" onClick={() => void copiarLink(video)} disabled={copiando === video.adId} className="text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300">
                    {copiando === video.adId ? "Preparando link…" : copiado === video.adId ? "Link copiado" : "Copiar link"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {preview ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label={`Prévia de ${preview.video.name}`} onClick={() => { previewRequest.current++; setPreview(null); }}>
          <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-xl bg-white shadow-xl dark:bg-[#0D1830]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2 dark:border-white/10">
              <h3 className="min-w-0 flex-1 truncate text-sm font-semibold" title={preview.video.name}>Prévia · {preview.video.name}</h3>
              <button type="button" onClick={() => { previewRequest.current++; setPreview(null); }} aria-label="Fechar prévia" className="h-7 px-2 text-zinc-500 hover:text-zinc-900 dark:hover:text-white">×</button>
            </div>
            <div className="flex min-h-72 flex-1 items-center justify-center overflow-auto bg-zinc-100 p-3 dark:bg-zinc-950">
              {preview.carregando ? <p className="text-sm text-zinc-500">Carregando a prévia…</p> : null}
              {preview.erro ? <p role="alert" className="px-4 text-center text-sm text-red-600">{preview.erro}</p> : null}
              {preview.url ? <iframe src={preview.url} title={`Prévia de ${preview.video.name}`} width="340" height="600" className="shrink-0 rounded-md border-0 bg-white" sandbox="allow-scripts allow-same-origin allow-popups" /> : null}
            </div>
            {preview.url ? (
              <div className="flex items-center justify-end gap-3 border-t border-zinc-200 px-3 py-2 text-xs dark:border-white/10">
                <button type="button" onClick={() => void copiarLink(preview.video)} disabled={copiando === preview.video.adId} className="font-medium text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-300">
                  {copiando === preview.video.adId ? "Preparando link…" : copiado === preview.video.adId ? "Link copiado" : "Copiar link da prévia"}
                </button>
                <a href={preview.url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 hover:underline dark:text-blue-300">Abrir link ↗</a>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
