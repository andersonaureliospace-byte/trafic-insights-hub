"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Btn } from "@/components/estrategia/ui";
import { loadClientes, type Cliente } from "@/components/estrategia/use-carteira";
import { NotasCliente } from "./notas-cliente";
import { FeedbackAutomatico } from "./feedback-automatico";
import { FeedbackMetricas } from "./feedback-metricas";
import { FeedbackVideos } from "./feedback-videos";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Feedback por print: a IA pode revisar ou sugerir uma mensagem quando a pessoa pedir; nada é enviado automaticamente.

interface Anexo {
  key: string;
  file: File;
  preview: string;
  path: string | null;
  mime: string;
  progress: number;
  error: string | null;
}

const inputCls = "w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm dark:border-white/10 dark:bg-[#14223F]";
const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const keyOf = () => Math.random().toString(36).slice(2, 10);
function put(url: string, file: Blob, mime: string, apikey: string | null, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mime || "application/octet-stream");
    xhr.setRequestHeader("x-upsert", "true");
    if (apikey) xhr.setRequestHeader("apikey", apikey);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Erro ${xhr.status} ao subir o arquivo.`)));
    xhr.onerror = () => reject(new Error("A conexão caiu no envio do arquivo."));
    xhr.send(file);
  });
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: url.includes("prefs") ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const txt = await r.text();
  let d: { error?: string } & Record<string, unknown>;
  try {
    d = JSON.parse(txt);
  } catch {
    throw new Error(r.status === 504 ? "A IA demorou demais. Tente de novo." : `O servidor respondeu um erro (${r.status}).`);
  }
  if (d.error) throw new Error(d.error);
  return d as T;
}

export async function subir(file: Blob, kind: "print" | "audio", name: string, mime: string, onProgress: (p: number) => void) {
  const up = await post<{ upload_url: string; apikey: string | null; path: string }>("/api/feedbacks/print", {
    action: "upload",
    kind,
    mime,
    bytes: file.size,
    name,
  });
  await put(up.upload_url, file, mime, up.apikey, onProgress);
  return up.path;
}

export function NovoFeedbackPrint({
  onClose,
  onCreated,
  clienteId,
  enviarAqui = false,
  initialText,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
  clienteId?: string; // Etapa 291: já abre com o cliente escolhido (atalho do Acompanhamento)
  enviarAqui?: boolean; // revisa e envia aqui mesmo, sem ir pra aba Feedbacks
  initialText?: string;
}) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [cq, setCq] = useState("");
  const [abrirCli, setAbrirCli] = useState(true);
  const [anexos, setAnexos] = useState<Anexo[]>([]);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    loadClientes()
      .then((l) => {
        const list = l.filter((c) => c.selected && !c.archived).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        setClientes(list);
        const pre = clienteId ? list.find((c) => c.id === clienteId.replace(/^act_/, "")) : undefined;
        if (pre) {
          setCliente(pre);
          setAbrirCli(false);
        }
      })
      .catch(() => {});
  }, [clienteId]);

  const lista = useMemo(() => {
    const t = flat(cq).split(/\s+/).filter(Boolean);
    return clientes.filter((c) => t.every((x) => flat(`${c.name} ${c.responsible ?? ""}`).includes(x))).slice(0, 60);
  }, [clientes, cq]);

  const upd = (key: string, patch: Partial<Anexo>) => setAnexos((xs) => xs.map((a) => (a.key === key ? { ...a, ...patch } : a)));

  const anexar = useCallback((files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length === 0) return;
    const novos = imgs.map((file) => ({ key: keyOf(), file, preview: URL.createObjectURL(file), path: null, mime: file.type || "image/png", progress: 0, error: null }));
    setAnexos((xs) => [...xs, ...novos].slice(0, 8));
    for (const a of novos) {
      subir(a.file, "print", a.file.name || "print.png", a.mime, (p) => upd(a.key, { progress: p }))
        .then((path) => upd(a.key, { path, progress: 100 }))
        .catch((e) => upd(a.key, { error: (e as Error).message }));
    }
  }, []);

  // Ctrl+V com o print copiado
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.some((f) => f.type.startsWith("image/"))) {
        e.preventDefault();
        anexar(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [anexar]);

  const subindo = anexos.some((a) => !a.path && !a.error);
  const prontos = anexos.filter((a) => a.path);

  // ---- Etapa 291: revisar e enviar aqui mesmo ----
  const [rev, setRev] = useState<{ id: string; resumo: string; prints: string[]; grupo: string | null; aiErro: string | null } | null>(null);
  const hojeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const mais = (n: number) => {
    const [y, m, d] = hojeSP.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  // Etapa 340: o "próximo feedback" saiu — a aba Feedback calcula sozinha quando o cliente volta pra Pendentes
  const proximo = mais(7);
  const programar = false;
  const [enviando, setEnviando] = useState(false);
  // Etapa 315: programar o envio (dia e hora) — sai pelo estr-tick, que roda a cada 15 min
  const [agendarAberto, setAgendarAberto] = useState(false);
  const [quandoAg, setQuandoAg] = useState(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setMinutes(0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [enviado, setEnviado] = useState<string | null>(null);

  async function abrirRevisao(id: string) {
    const d = (await fetch("/api/feedbacks", { cache: "no-store" }).then((r) => r.json())) as {
      feedbacks?: Array<{ id: string; resumo: string | null; print_urls?: string[]; wa_group_name: string | null; wa_group_id: string | null; ai_error: string | null }>;
    };
    const f = d.feedbacks?.find((x) => x.id === id);
    if (!f) {
      onCreated(id);
      return;
    }
    setRev({ id, resumo: f.resumo ?? "", prints: f.print_urls ?? [], grupo: f.wa_group_name ?? f.wa_group_id, aiErro: f.ai_error });
  }

  async function enviar() {
    if (!rev) return;
    setEnviando(true);
    setErro(null);
    try {
      const r1 = await fetch("/api/feedbacks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rev.id, resumo: rev.resumo }) }).then((x) => x.json());
      if (r1.error) throw new Error(r1.error);
      const r2 = await post<{ tarefa?: { concluidas: number; proximo: string | null } | null }>("/api/feedbacks/enviar", { id: rev.id, proximo: programar ? proximo : null });
      const t = r2.tarefa;
      setEnviado(
        `Enviado pro grupo ✓${t?.concluidas ? " · tarefa de feedback concluída" : ""}${t?.proximo ? ` · próximo em ${t.proximo.split("-").reverse().slice(0, 2).join("/")}` : ""}`,
      );
      window.dispatchEvent(new Event("feedbacks:changed"));
    } catch (e) {
      setErro((e as Error).message);
    }
    setEnviando(false);
  }

  async function agendar() {
    if (!rev) return;
    setEnviando(true);
    setErro(null);
    try {
      const quando = new Date(quandoAg);
      if (Number.isNaN(quando.getTime())) throw new Error("Escolha o dia e a hora.");
      await post("/api/feedbacks/agendar", { id: rev.id, quando: quando.toISOString(), resumo: rev.resumo, proximo: programar ? proximo : null });
      const dia = quando.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
      const hora = quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      setEnviado(`Programado pra ${dia} às ${hora} ✓ (sai em até 15 min depois desse horário)`);
      window.dispatchEvent(new Event("feedbacks:changed"));
    } catch (e) {
      setErro((e as Error).message);
    }
    setEnviando(false);
  }

  async function salvarRascunho(texto: string) {
    if (!cliente || !texto.trim()) return;
    setGerando(true);
    setErro(null);
    try {
      const r = await post<{ id: string }>("/api/feedbacks/print", {
        action: "criar",
        ad_account_id: cliente.id,
        prints: prontos.map((a) => ({ path: a.path, mime: a.mime })),
        pontos: texto.trim(),
        semIa: true,
        titulo: "Feedback do cliente",
      });
      anexos.forEach((a) => URL.revokeObjectURL(a.preview));
      if (enviarAqui) await abrirRevisao(r.id);
      else onCreated(r.id);
    } catch (e) {
      setErro((e as Error).message);
    }
    setGerando(false);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !gerando && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gerando, onClose]);

  if (rev) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center gap-3 bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Revisar e enviar feedback">
        <div className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#0D1830]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3 dark:border-white/10">
            <h2 className="truncate text-base font-semibold">
              📸 Feedback · {cliente?.name}
              {cliente ? (
                <a href={adsManagerUrl(cliente.id)} target="_blank" rel="noopener noreferrer" title="Abrir no Gerenciador de Anúncios" className="ml-2 text-xs font-medium text-blue-700 hover:underline dark:text-blue-300">
                  ↗ Gerenciador
                </a>
              ) : null}
            </h2>
            <button onClick={onClose} disabled={enviando} aria-label="Fechar" className="rounded px-2 text-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">×</button>
          </div>
          <div className="flex flex-col gap-3 overflow-y-auto p-5">
            <div className="rounded-lg bg-[#efeae2] p-3 dark:bg-[#0b141a]">
              <p className="mb-2 text-center text-xs text-zinc-500">{rev.grupo ? `Vai pro grupo “${rev.grupo}”` : "Sem grupo de WhatsApp vinculado a esse cliente"}</p>
              {rev.prints.length === 0 && rev.resumo.trim() ? (
                <div className="ml-auto mb-1.5 w-[85%] rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 py-2 shadow-sm dark:bg-[#005c4b]">
                  <p className="text-sm whitespace-pre-wrap text-zinc-900 dark:text-zinc-100">{rev.resumo.trim()}</p>
                </div>
              ) : null}
              {rev.prints.map((u, i) => (
                <div key={u} className="ml-auto mb-1.5 w-[85%] rounded-lg rounded-tr-none bg-[#d9fdd3] p-1.5 shadow-sm dark:bg-[#005c4b]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- prévia do print */}
                  <img src={u} alt="" className="w-full rounded-md" />
                  {i === rev.prints.length - 1 && rev.resumo.trim() ? (
                    <p className="px-1.5 pt-1.5 text-sm whitespace-pre-wrap text-zinc-900 dark:text-zinc-100">{rev.resumo.trim()}</p>
                  ) : null}
                </div>
              ))}
            </div>
            {rev.aiErro ? <p className="text-xs text-amber-600">Não foi possível preparar o texto ({rev.aiErro}). Escreva o texto abaixo.</p> : null}
            <label className="text-xs font-semibold tracking-wide text-zinc-500 uppercase" htmlFor="fp-rev">{rev.prints.length ? "Texto (vai de legenda no print)" : "Mensagem"}</label>
            <textarea
              id="fp-rev"
              value={rev.resumo}
              onChange={(e) => setRev({ ...rev, resumo: e.target.value })}
              rows={6}
              disabled={!!enviado}
              className={`${inputCls} py-2`}
            />
            {agendarAberto && !enviado ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 p-2 text-xs dark:border-white/10">
                <label htmlFor="fp-quando" className="text-zinc-600 dark:text-zinc-400">Enviar em</label>
                <input
                  id="fp-quando"
                  type="datetime-local"
                  value={quandoAg}
                  onChange={(e) => setQuandoAg(e.target.value)}
                  className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#14223F]"
                />
                <Btn small primary onClick={() => void agendar()} disabled={enviando || !rev.grupo || !quandoAg}>
                  {enviando ? "Programando…" : "Confirmar"}
                </Btn>
                <span className="text-xs text-zinc-500">Sai em até 15 min depois do horário escolhido.</span>
              </div>
            ) : null}
            {erro ? <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
            {enviado ? <div className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">{enviado}</div> : null}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-zinc-200 p-3 dark:border-white/10">
            {enviado ? (
              <Btn primary onClick={onClose}>Fechar</Btn>
            ) : (
              <>
                <Btn onClick={() => setAgendarAberto((v) => !v)} disabled={enviando || !rev.grupo}>🕒 Programar envio</Btn>
                <Btn primary onClick={() => void enviar()} disabled={enviando || !rev.grupo}>{enviando ? "Enviando…" : "📤 Enviar pro grupo"}</Btn>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center gap-3 bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Feedback por print">
      <div className={`flex max-h-[94vh] w-full ${cliente && !abrirCli ? "max-w-7xl" : "max-w-xl"} flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#0D1830]`}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3 dark:border-white/10">
          <h2 className="text-base font-semibold">📸 Feedback por print</h2>
          <button onClick={onClose} disabled={gerando} aria-label="Fechar" className="rounded px-2 text-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">×</button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto p-5">
          {/* cliente */}
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">1. Cliente</span>
            {cliente && !abrirCli ? (
              <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-white/10">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {cliente.name}
                    <a
                      href={adsManagerUrl(cliente.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abrir no Gerenciador de Anúncios"
                      className="ml-2 rounded border border-zinc-300 px-1.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-600/10 dark:border-white/10 dark:text-blue-300"
                    >
                      ↗ Gerenciador
                    </a>
                  </span>
                  <span className="text-xs text-zinc-500">{cliente.responsible ?? ""}</span>
                  <Btn small onClick={() => setAbrirCli(true)}>Trocar</Btn>
              </div>
            ) : (
              <div className="rounded-lg border border-zinc-200 p-2 dark:border-white/10">
                <input autoFocus value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Pesquisar cliente…" aria-label="Pesquisar cliente" className={`${inputCls} mb-2 h-8`} />
                <div className="max-h-40 overflow-y-auto">
                  {lista.length === 0 ? <p className="px-1 py-2 text-xs text-zinc-500">{clientes.length ? "Nenhum cliente com esse nome." : "Carregando…"}</p> : null}
                  {lista.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setCliente(c);
                        setAbrirCli(false);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-white/5"
                    >
                      <span className="flex-1 truncate">{c.name}</span>
                      <span className="text-xs text-zinc-500">{c.responsible ?? ""}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {cliente && !abrirCli ? (
            <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
              <FeedbackMetricas key={cliente.id} accountId={cliente.id} nome={cliente.name} />
              <FeedbackVideos key={`videos-${cliente.id}`} accountId={cliente.id} />
            </div>
          ) : null}

          {/* prints */}
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">3. Prints para acompanhar a mensagem <span className="font-normal normal-case">(opcional)</span></span>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                anexar([...e.dataTransfer.files]);
              }}
              className="rounded-lg border-2 border-dashed border-zinc-300 p-3 dark:border-white/15"
            >
              {anexos.length > 0 ? (
                <div className="mb-2 grid grid-cols-3 gap-2">
                  {anexos.map((a) => (
                    <div key={a.key} className="relative overflow-hidden rounded-md bg-zinc-100 dark:bg-white/5">
                      {/* eslint-disable-next-line @next/next/no-img-element -- prévia local */}
                      <img src={a.preview} alt="" className="h-24 w-full object-cover" />
                      {!a.path ? (
                        <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[11px] text-white">{a.error ? "erro" : `subindo ${a.progress}%`}</span>
                      ) : null}
                      <button
                        onClick={() => {
                          URL.revokeObjectURL(a.preview);
                          setAnexos((xs) => xs.filter((x) => x.key !== a.key));
                        }}
                        aria-label="Remover print"
                        className="absolute top-1 right-1 rounded-full bg-black/60 px-1.5 text-xs text-white"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              <p className="text-center text-sm text-zinc-500">
                Cole com <b>Ctrl+V</b>, arraste aqui ou{" "}
                <button onClick={() => fileRef.current?.click()} className="font-medium text-blue-600 hover:underline dark:text-blue-400">escolha o arquivo</button>
              </p>
              <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { anexar([...(e.target.files ?? [])]); e.target.value = ""; }} />
            </div>
          </div>

          {cliente ? (
            <FeedbackAutomatico
              key={cliente.id}
              ocupado={gerando || subindo}
              accountId={cliente.id}
              prints={prontos.map((a) => ({ path: a.path!, mime: a.mime }))}
              initialText={initialText}
              onUsar={(t) => void salvarRascunho(t)}
            />
          ) : null}

          {cliente ? <NotasCliente key={cliente.id} clienteId={cliente.id} /> : null}

          {erro ? <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{erro}</div> : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 p-3 dark:border-white/10">
          <span className="mr-auto text-xs text-zinc-500">{subindo ? "Subindo prints…" : gerando ? "Salvando sua mensagem…" : ""}</span>
          <Btn onClick={onClose} disabled={gerando}>Cancelar</Btn>
        </div>
      </div>
    </div>
  );
}
