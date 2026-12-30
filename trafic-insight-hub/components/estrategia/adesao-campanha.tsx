"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LEMBRETE_PADRAO, mensagemPadrao, mesLongo, type Anexo, type Campanha, type ContaAdesao, type Promo } from "@/lib/estrategia/adesao";
import { Btn } from "./ui";

// Dez/2026: Adesão → janela de envio. Três usos: campanha nova do mês, enviar pra quem ficou de fora e cobrar quem não
// respondeu. O envio pede uma confirmação com o número de grupos antes de sair.

const campo = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-[#14223F]";
const rotulo = "mb-1.5 block text-sm font-medium";
const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type ModoEnvio = "nova" | "falta" | "lembrete";
interface Arquivo {
  key: string;
  nome: string;
  pct: number;
  erro: string | null;
  anexo: Anexo | null;
}

export async function postAdesao<T = { ok: true }>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/estrategia/adesao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const txt = await r.text();
  let d: { error?: string };
  try {
    d = JSON.parse(txt);
  } catch {
    throw new Error(`O servidor demorou ou respondeu um erro (${r.status}). Atualize a tela antes de tentar de novo.`);
  }
  if (d.error) throw new Error(d.error);
  return d as T;
}

async function subirArquivo(file: File, onPct: (n: number) => void): Promise<Anexo> {
  const mime = file.type || "application/octet-stream";
  const up = (await fetch("/api/estrategia/disparos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "upload", mime, bytes: file.size, name: file.name }),
  }).then((r) => r.json())) as { error?: string; upload_url: string; apikey: string | null; url: string };
  if (up.error) throw new Error(up.error);
  await new Promise<void>((ok, erro) => {
    const x = new XMLHttpRequest();
    x.open("PUT", up.upload_url);
    x.setRequestHeader("content-type", mime);
    x.setRequestHeader("x-upsert", "true");
    if (up.apikey) x.setRequestHeader("apikey", up.apikey);
    x.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : erro(new Error(`Erro ${x.status} ao subir o arquivo.`)));
    x.onerror = () => erro(new Error("A conexão caiu no envio do arquivo."));
    x.send(file);
  });
  return { url: up.url, mime, fileName: file.name, bytes: file.size };
}

export function JanelaCampanha({
  modo,
  mesInicial,
  mesesLivres,
  campanha,
  contas,
  onClose,
  onEnviado,
}: {
  modo: ModoEnvio;
  mesInicial: string;
  mesesLivres: string[];
  campanha: Campanha | null;
  contas: ContaAdesao[]; // só as que podem receber nesse modo
  onClose: () => void;
  onEnviado: (mes: string, aviso: string) => void;
}) {
  const [mes, setMes] = useState(mesInicial);
  const [promos, setPromos] = useState<Promo[]>(() => (modo === "nova" ? [1, 2, 3].map((n) => ({ id: `n${n}`, nome: "", detalhe: "" })) : (campanha?.promos ?? [])));
  const [texto, setTexto] = useState<string | null>(modo === "nova" ? null : modo === "lembrete" ? LEMBRETE_PADRAO(mesInicial) : (campanha?.mensagem || null));
  const [arquivos, setArquivos] = useState<Arquivo[]>([]);
  const [sel, setSel] = useState(() => new Set(contas.filter((c) => c.grupo && !c.propria).map((c) => c.id))); // loja própria já entra aderida: não precisa da pergunta
  const [busca, setBusca] = useState("");
  const [horas, setHoras] = useState(24);
  const [agendar, setAgendar] = useState(false);
  const [quando, setQuando] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const seq = useRef(10);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && !enviando && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose, enviando]);

  const validas = promos.filter((p) => p.nome.trim());
  const mensagem = texto ?? mensagemPadrao(mes, promos);
  const semGrupo = contas.filter((c) => !c.grupo);
  const lista = useMemo(() => {
    const t = flat(busca).split(/\s+/).filter(Boolean);
    return contas.filter((c) => c.grupo && t.every((x) => flat(`${c.nome} ${c.responsavel ?? ""}`).includes(x)));
  }, [contas, busca]);
  const perguntar = contas.filter((c) => c.grupo && !c.propria);
  const nProprias = contas.filter((c) => c.propria).length;
  const todasMarcadas = perguntar.length > 0 && perguntar.every((c) => sel.has(c.id));
  const nGrupos = new Set(contas.filter((c) => c.grupo && sel.has(c.id)).map((c) => c.grupo)).size;
  const subindo = arquivos.some((a) => !a.anexo && !a.erro);
  const falta =
    modo !== "lembrete" && !validas.length ? "Coloque o nome de ao menos uma promoção."
    : !mensagem.trim() ? "Escreva a mensagem."
    : !nGrupos ? "Escolha ao menos uma conta."
    : subindo ? "Espere os arquivos terminarem de subir."
    : arquivos.some((a) => a.erro) ? "Tire o arquivo que deu erro."
    : agendar && !quando ? "Escolha o dia e a hora."
    : null;

  // Qualquer mudança depois de "Revisar" volta pra revisão.
  const mudar = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => {
    setConfirmar(false);
    setErro(null);
    f(...a);
  };
  const setPromo = mudar((id: string, patch: Partial<Promo>) => setPromos((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p))));
  const alternar = mudar((id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    }),
  );

  function anexar(files: FileList | null) {
    setConfirmar(false);
    for (const f of Array.from(files ?? []).slice(0, 9 - arquivos.length)) {
      const key = `f${seq.current++}`;
      const upd = (p: Partial<Arquivo>) => setArquivos((l) => l.map((a) => (a.key === key ? { ...a, ...p } : a)));
      setArquivos((l) => [...l, { key, nome: f.name, pct: 0, erro: null, anexo: null }]);
      subirArquivo(f, (pct) => upd({ pct })).then((anexo) => upd({ anexo, pct: 100 }), (e: Error) => upd({ erro: e.message }));
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  async function enviar() {
    if (falta) return setErro(falta);
    if (!confirmar) return setConfirmar(true);
    setEnviando(true);
    setErro(null);
    try {
      const contasSel = [...sel];
      const r = await postAdesao<{ grupos: number }>(
        modo === "lembrete"
          ? { acao: "lembrar", mes, contas: contasSel, mensagem }
          : {
              acao: "enviar",
              mes,
              promos: validas,
              mensagem,
              anexos: arquivos.map((a) => a.anexo),
              avisarHoras: horas,
              contas: contasSel,
              ...(agendar ? { agendarPara: new Date(quando).toISOString() } : {}),
            },
      );
      const g = `${r.grupos} ${r.grupos === 1 ? "grupo" : "grupos"}`;
      onEnviado(mes, agendar ? `Agendado pra ${g}.` : `Enviando pra ${g}, um a cada 10 a 20 segundos.`);
    } catch (e) {
      setErro((e as Error).message);
      setConfirmar(false);
      setEnviando(false);
    }
  }

  const titulo = modo === "nova" ? "Nova campanha" : modo === "falta" ? `Enviar pra quem falta: ${mesLongo(mes)}` : `Cobrar resposta: ${mesLongo(mes)}`;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#0D1830]">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3 dark:border-white/10">
          <h2 className="font-display text-lg font-bold">{titulo}</h2>
          <button onClick={onClose} disabled={enviando} aria-label="Fechar" className="rounded px-2 text-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">×</button>
        </div>

        <div className="grid min-h-0 gap-6 overflow-y-auto p-5 md:grid-cols-[1.35fr_1fr]">
          <div className="flex min-w-0 flex-col gap-5">
            {modo === "nova" ? (
              <>
                <label className="block">
                  <span className={rotulo}>Mês</span>
                  <select value={mes} onChange={(e) => mudar(setMes)(e.target.value)} className={`${campo} h-10`}>
                    {mesesLivres.map((m) => <option key={m} value={m}>{mesLongo(m)}</option>)}
                  </select>
                </label>
                <div>
                  <span className={rotulo}>Promoções</span>
                  <div className="flex flex-col gap-2">
                    {promos.map((p, i) => (
                      <div key={p.id} className="flex items-start gap-2">
                        <span className="w-4 pt-2 text-sm text-zinc-500 tabular-nums">{i + 1}</span>
                        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1.4fr]">
                          <input value={p.nome} onChange={(e) => setPromo(p.id, { nome: e.target.value })} maxLength={80} placeholder="Nome (ex.: 10x 12,99)" aria-label={`Nome da promoção ${i + 1}`} className={campo} />
                          <input value={p.detalhe} onChange={(e) => setPromo(p.id, { detalhe: e.target.value })} maxLength={300} placeholder="Como funciona (opcional)" aria-label={`Como funciona a promoção ${i + 1}`} className={campo} />
                        </div>
                        <button onClick={() => mudar(setPromos)(promos.filter((x) => x.id !== p.id))} disabled={promos.length === 1} aria-label={`Tirar promoção ${i + 1}`} className="h-9 rounded px-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:hover:bg-white/5">×</button>
                      </div>
                    ))}
                  </div>
                  {promos.length < 6 ? (
                    <button onClick={() => mudar(setPromos)([...promos, { id: `n${seq.current++}`, nome: "", detalhe: "" }])} className="mt-2 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">
                      Adicionar promoção
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="ad-msg" className="text-sm font-medium">Mensagem</label>
                {modo === "nova" && texto != null ? (
                  <button onClick={() => mudar(setTexto)(null)} className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-300">Voltar ao texto automático</button>
                ) : null}
              </div>
              <textarea id="ad-msg" value={mensagem} onChange={(e) => mudar(setTexto)(e.target.value)} rows={modo === "lembrete" ? 6 : 12} maxLength={4000} className={`${campo} leading-relaxed`} />
            </div>

            {modo !== "lembrete" ? (
              <div>
                <span className={rotulo}>Artes e vídeos (vão antes do texto)</span>
                {modo === "falta" && campanha?.anexos.length ? <p className="mb-2 text-xs text-amber-700 dark:text-amber-300">O primeiro envio teve {campanha.anexos.length} {campanha.anexos.length === 1 ? "arquivo" : "arquivos"}. Anexe de novo pra esses grupos também receberem.</p> : null}
                {arquivos.map((a) => (
                  <div key={a.key} className="mb-1.5 flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                    <span className={a.erro ? "text-red-600 dark:text-red-400" : "text-zinc-500 tabular-nums"}>{a.erro ?? (a.anexo ? "pronto" : `${a.pct}%`)}</span>
                    <button onClick={() => mudar(setArquivos)(arquivos.filter((x) => x.key !== a.key))} aria-label={`Tirar ${a.nome}`} className="rounded px-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5">×</button>
                  </div>
                ))}
                <input ref={fileRef} type="file" multiple accept="image/*,video/*,audio/*,.pdf" className="hidden" onChange={(e) => anexar(e.target.files)} />
                <Btn onClick={() => fileRef.current?.click()} disabled={arquivos.length >= 9}>Anexar arquivo</Btn>
              </div>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Contas ({sel.size})</span>
                <button
                  onClick={() => mudar(setSel)(todasMarcadas ? new Set() : new Set(perguntar.map((c) => c.id)))}
                  className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-300"
                >
                  {todasMarcadas ? "Desmarcar todas" : "Marcar todas"}
                </button>
              </div>
              <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar conta ou gestor" aria-label="Pesquisar conta" className={`${campo} mb-2`} />
              <div className="h-64 overflow-y-auto rounded-lg border border-zinc-200 p-1 dark:border-white/10">
                {lista.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
                    <input type="checkbox" checked={sel.has(c.id)} onChange={() => alternar(c.id)} />
                    <span className="min-w-0 flex-1 truncate">{c.nome}</span>
                    <span className="text-xs text-zinc-500">{c.propria ? "loja própria" : c.responsavel}</span>
                  </label>
                ))}
              </div>
              {nProprias ? <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">{nProprias === 1 ? "1 loja própria já entra como aderida" : `${nProprias} lojas próprias já entram como aderidas`}, sem receber a mensagem. Marque se quiser mandar mesmo assim.</p> : null}
              {semGrupo.length ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Sem grupo de WhatsApp ligado, ficam de fora: {semGrupo.map((c) => c.nome).join(", ")}.</p> : null}
            </div>

            {modo === "nova" ? (
              <label className="block">
                <span className={rotulo}>Me avisar quem não respondeu</span>
                <select value={horas} onChange={(e) => mudar(setHoras)(Number(e.target.value))} className={`${campo} h-10`}>
                  <option value={6}>depois de 6 horas</option>
                  <option value={12}>depois de 12 horas</option>
                  <option value={24}>depois de 24 horas</option>
                  <option value={48}>depois de 48 horas</option>
                  <option value={72}>depois de 72 horas</option>
                  <option value={0}>não avisar</option>
                </select>
              </label>
            ) : null}
            {modo !== "lembrete" ? (
              <div>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={agendar} onChange={(e) => mudar(setAgendar)(e.target.checked)} /> Agendar o envio
                </label>
                {agendar ? <input type="datetime-local" value={quando} onChange={(e) => mudar(setQuando)(e.target.value)} aria-label="Dia e hora do envio" className={`${campo} mt-2`} /> : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-200 px-5 py-3 dark:border-white/10">
          <Aviso>{erro ? <span className="text-red-600 dark:text-red-400">{erro}</span> : confirmar ? <b>A mensagem vai pra {nGrupos} {nGrupos === 1 ? "grupo de cliente" : "grupos de clientes"}. Confirma?</b> : null}</Aviso>
          {confirmar ? <Btn onClick={() => setConfirmar(false)} disabled={enviando}>Voltar</Btn> : null}
          <Btn primary onClick={() => void enviar()} disabled={enviando}>
            {enviando ? "Enviando…" : confirmar ? (agendar ? "Confirmar agendamento" : "Confirmar envio") : `${agendar ? "Agendar" : "Enviar"} pra ${nGrupos} ${nGrupos === 1 ? "grupo" : "grupos"}`}
          </Btn>
        </div>
      </div>
    </div>
  );
}

const Aviso = ({ children }: { children: ReactNode }) => <div role="status" className="mr-auto min-w-0 text-sm">{children}</div>;
