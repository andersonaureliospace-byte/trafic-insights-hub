"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { api, area, campo, Campo, Erro } from "@/components/hype/meta/base";
import { enviarArquivo } from "@/components/hype/meta/enviar";
import { Previa, Resultado, type Feito } from "@/components/hype/meta/finalizar";
import { MapaPonto } from "@/components/hype/meta/mapa";
import { escolherPasta, lerPasta, liberada, pastaSalva, prepararCriativos, temPasta, type Criativo } from "@/components/hype/meta/pasta";
import type { AnuncioPlano, Midia, Plano } from "@/lib/hype/meta-gestor";
import type { AnuncioRascunho, ConjuntoRascunho, Rascunho, SaidaIA } from "@/lib/hype/meta-ia";

// Etapa 380: criar anúncio com IA — escolhe os criativos da pasta, escreve o pedido, revisa e cria.
type PastaSalva = NonNullable<Awaited<ReturnType<typeof pastaSalva>>>;

export function CriarIA({ conta, pedidoInicial }: { conta: string; pedidoInicial: string }) {
  const [pasta, setPasta] = useState<PastaSalva | null>(null);
  const [criativos, setCriativos] = useState<Criativo[]>([]);
  const [lendo, setLendo] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [pedido, setPedido] = useState(pedidoInicial);
  const [pedidos, setPedidos] = useState<string[]>([]);
  const [saida, setSaida] = useState<SaidaIA | null>(null);
  const [fala, setFala] = useState<{ t: string; pergunta: boolean } | null>(null);
  const [r, setR] = useState<Rascunho | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [previa, setPrevia] = useState<{ plano: Plano; linhas: string[]; avisos: string[] } | null>(null);
  const [feito, setFeito] = useState<Feito | null>(null);
  const [estado, setEstado] = useState("");
  const [erro, setErro] = useState("");
  const enviados = useRef(new Map<string, Midia>()); // não reenvia o mesmo arquivo a cada conferência
  const urls = useRef<string[]>([]);
  const vivo = useRef(true);

  const guardar = useCallback((cs: Criativo[]) => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = cs.map((c) => c.url);
    setCriativos(cs);
    setMarcados((m) => m.filter((n) => cs.some((c) => c.nome === n)));
  }, []);
  const abrir = useCallback(
    async (p: PastaSalva, pedir: boolean) => {
      if (!(await liberada(p, pedir))) return;
      setLendo(true);
      try {
        const cs = await lerPasta(p);
        if (vivo.current) guardar(cs);
      } finally {
        if (vivo.current) setLendo(false);
      }
    },
    [guardar],
  );
  useEffect(() => {
    vivo.current = true;
    void pastaSalva(conta).then((p) => {
      if (!p || !vivo.current) return;
      setPasta(p);
      abrir(p, false).catch(() => {}); // pasta movida ou sem permissão: o botão resolve
    });
    return () => {
      vivo.current = false;
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      urls.current = [];
    };
  }, [conta, abrir]);

  const tentar = async (f: () => Promise<void>) => {
    setErro("");
    try {
      await f();
    } catch (e) {
      setErro((e as Error).message);
    }
    setEstado("");
  };
  const conectar = () =>
    tentar(async () => {
      const p = await escolherPasta(conta);
      if (!p) return;
      setPasta(p);
      await abrir(p, true);
    });
  const reabrir = () => tentar(() => abrir(pasta!, true));

  const pedir = () =>
    tentar(async () => {
      setEstado("A IA está montando…");
      setPrevia(null);
      setFeito(null);
      const texto = pedido.trim();
      const d = await api<{ pergunta?: string; resposta?: string; saida: SaidaIA; rascunho?: Rascunho; avisos?: string[] }>("/api/hype/meta/ia", {
        conta,
        pedido: texto,
        arquivos: criativos.map((c) => ({ nome: c.nome, tipo: c.tipo, formato: c.formato, marcado: marcados.includes(c.nome) })),
        anterior: saida ? { pedidos, saida } : null,
      });
      setSaida(d.saida);
      setPedidos((x) => [...x, texto]);
      setPedido("");
      setFala({ t: d.pergunta ?? d.resposta ?? "", pergunta: !!d.pergunta });
      if (d.rascunho) {
        setR(d.rascunho);
        setAvisos(d.avisos ?? []);
      }
    });
  const recomecar = () => {
    setSaida(null);
    setPedidos([]);
    setFala(null);
    setR(null);
    setAvisos([]);
    setPrevia(null);
    setFeito(null);
    setErro("");
  };

  const mudar = (i: number, p: Partial<ConjuntoRascunho>) => {
    setPrevia(null);
    setR((x) => x && { ...x, conjuntos: x.conjuntos.map((c, k) => (k === i ? { ...c, ...p } : c)) });
  };
  const mudarAd = (i: number, j: number, p: Partial<AnuncioRascunho>) => mudar(i, { anuncios: r!.conjuntos[i].anuncios.map((a, k) => (k === j ? { ...a, ...p } : a)) });

  const conferir = () =>
    tentar(async () => {
      setPrevia(null);
      const midia = async (nome: string): Promise<Midia> => {
        const c = criativos.find((x) => x.nome === nome);
        if (!c) throw new Error(`O arquivo "${nome}" não está mais na pasta.`);
        const k = `${nome}|${c.file.size}|${c.file.lastModified}`;
        const ja = enviados.current.get(k);
        if (ja) return ja;
        const m = await enviarArquivo(conta, c.file, (t) => setEstado(`${c.file.name}: ${t}`), () => vivo.current);
        enviados.current.set(k, m);
        return m;
      };
      const { onde: _o, sem_orcamento: _s, botao_padrao: _b, conjuntos, ...resto } = r!;
      void _b;
      void _o;
      void _s;
      const plano: Plano = { ...resto, conjuntos: [] };
      for (const { copias: _c, original: _g, anuncios, ...s } of conjuntos) {
        void _c;
        void _g;
        const ads: AnuncioPlano[] = [];
        for (const { feed, story, post_capa: _p, post_legenda: _l, ...a } of anuncios) {
          void _p;
          void _l;
          ads.push(feed ? { ...a, midia: story ? { feed: await midia(feed), story: await midia(story) } : await midia(feed) } : a);
        }
        plano.conjuntos.push({ ...s, anuncios: ads });
      }
      setEstado("Conferindo com a Meta…");
      setPrevia({ plano, ...(await api<{ linhas: string[]; avisos: string[] }>("/api/hype/meta/criar", { conta, plano })) });
    });
  const criar = () =>
    tentar(async () => {
      const { plano } = previa!;
      setPrevia(null); // um clique, uma criação
      setEstado("Criando na Meta… não feche a tela.");
      setFeito(await api<Feito>("/api/hype/meta/criar", { conta, plano, aplicar: true }));
      setR(null);
      setSaida(null);
      setPedidos([]);
      setFala(null);
    });

  const ocupado = !!estado;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">1. Criativos{pasta && criativos.length ? <span className="font-normal text-zinc-500"> · pasta {pasta.name}</span> : null}</h2>
          {pasta ? <Btn small onClick={() => void reabrir()} disabled={lendo}>{criativos.length ? "↻ Atualizar" : `Abrir pasta ${pasta.name}`}</Btn> : null}
          {typeof window !== "undefined" && temPasta() ? <Btn small primary={!pasta} onClick={() => void conectar()} disabled={lendo}>{pasta ? "Trocar pasta" : "Conectar pasta do computador"}</Btn> : null}
          <label className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-zinc-300 px-2 text-xs font-medium hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">
            Escolher arquivos
            <input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.jfif,.mp4,.mov,.m4v" className="sr-only" onChange={(e) => {
              const fs = [...(e.target.files ?? [])];
              e.target.value = "";
              void prepararCriativos(fs.map((file) => ({ nome: file.name, file }))).then((novos) => {
                const nomes = new Set(novos.map((n) => n.nome));
                const ficam = criativos.filter((c) => !nomes.has(c.nome));
                urls.current = [...urls.current, ...novos.map((n) => n.url)];
                setCriativos([...novos, ...ficam].slice(0, 60));
                setMarcados((m) => [...new Set([...m, ...nomes])]);
              });
            }} />
          </label>
        </div>
        {lendo ? <p className="text-sm text-zinc-500">Lendo a pasta…</p> : null}
        {criativos.length ? (
          <>
            <p className="text-xs text-zinc-500">Clique nos que quer usar{marcados.length ? ` (${marcados.length} marcado${marcados.length === 1 ? "" : "s"})` : ""}. Os mais novos aparecem primeiro.</p>
            <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-6">
              {criativos.map((c) => {
                const on = marcados.includes(c.nome);
                return (
                  <button key={c.nome} type="button" aria-pressed={on} title={c.nome} onClick={() => setMarcados((m) => (on ? m.filter((x) => x !== c.nome) : [...m, c.nome]))} className={`overflow-hidden rounded-lg border-2 text-left ${on ? "border-blue-500" : "border-zinc-200 hover:border-zinc-400 dark:border-white/10"}`}>
                    <Mini c={c} className="aspect-[4/5] w-full" />
                    <span className="block truncate px-1.5 pt-1 text-[11px]">{c.nome.split("/").pop()}</span>
                    <span className="block px-1.5 pb-1 text-[11px] text-zinc-500">{c.tipo === "video" ? "vídeo" : "imagem"}{c.formato ? ` · ${c.formato}` : ""}</span>
                  </button>
                );
              })}
            </div>
          </>
        ) : !lendo ? <p className="text-sm text-zinc-500">{pasta ? "Clique em abrir pra liberar a pasta de novo." : "Conecte a pasta do cliente. O Hub lembra dela na próxima vez. Também dá pra pedir com um post do Instagram, sem pasta."}</p> : null}
      </Card>

      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">2. {r ? "Pedir um ajuste" : "O que você quer criar?"}</h2>
        {pedidos.length ? <ul className="space-y-1 text-sm text-zinc-500">{pedidos.map((p, i) => <li key={i} className="whitespace-pre-wrap">Você: {p}</li>)}</ul> : null}
        {fala?.t ? <p className={`text-sm ${fala.pergunta ? "font-medium text-amber-700 dark:text-amber-300" : ""}`}>{fala.t}</p> : null}
        <textarea
          rows={4}
          value={pedido}
          onChange={(e) => setPedido(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && pedido.trim() && !ocupado) void pedir();
          }}
          aria-label="Pedido"
          placeholder={r ? "Ex.: deixa a legenda mais curta e muda o orçamento pra R$ 25" : "Ex.: duplica o conjunto de Salvador que está ativo com os criativos que marquei, R$ 30 por dia, começando amanhã. Legenda: …"}
          className={area}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Btn primary onClick={() => void pedir()} disabled={ocupado || !pedido.trim()}>{r || fala?.pergunta ? "Enviar" : "Montar anúncio"}</Btn>
          {pedidos.length ? <Btn onClick={recomecar} disabled={ocupado}>Começar de novo</Btn> : null}
          {estado ? <span role="status" className="text-sm text-zinc-500">{estado}</span> : null}
        </div>
        <Erro>{erro}</Erro>
      </Card>

      {r ? (
        <fieldset disabled={ocupado} className="flex flex-col gap-4">
          <Card className="flex flex-col gap-4 p-4">
            <div>
              <h2 className="text-sm font-semibold">3. Revise</h2>
              <p className="text-xs text-zinc-500">{r.onde}{r.instagram ? ` · @${r.instagram}` : ""}. Dá pra mudar aqui direto ou pedir pra IA.</p>
            </div>
            {avisos.map((a) => <p key={a} className="text-sm font-medium text-amber-700 dark:text-amber-300">{a}</p>)}
            {r.campanha ? (
              <div className="flex flex-wrap gap-3">
                <Campo label="Nome da campanha" className="min-w-64 flex-1"><input value={r.campanha.nome} onChange={(e) => { setPrevia(null); setR({ ...r, campanha: { ...r.campanha!, nome: e.target.value } }); }} className={campo} /></Campo>
                {r.campanha.orcamento_diario || r.campanha.orcamento_total ? <p className="self-end pb-2 text-sm">R$ {(r.campanha.orcamento_diario ?? r.campanha.orcamento_total)!.toFixed(2).replace(".", ",")} {r.campanha.orcamento_diario ? "por dia" : "no total"}</p> : null}
              </div>
            ) : null}
            {r.conjuntos.map((s, i) => <Conjunto key={i} s={s} semOrcamento={r.sem_orcamento} botao={r.botao_padrao} marcados={marcados} criativos={criativos} onMudar={(p) => mudar(i, p)} onAd={(j, p) => mudarAd(i, j, p)} />)}
            {!previa ? <div><Btn primary onClick={() => void conferir()} disabled={ocupado}>Enviar arquivos e conferir</Btn></div> : null}
          </Card>
          {previa ? <Previa linhas={previa.linhas} avisos={previa.avisos} onCriar={() => void criar()} /> : null}
        </fieldset>
      ) : null}
      {feito ? <Resultado conta={conta} feito={feito} /> : null}
    </div>
  );
}

function Mini({ c, className }: { c: Criativo | undefined; className: string }) {
  if (!c) return <div className={`${className} bg-zinc-200 dark:bg-white/5`} />;
  // eslint-disable-next-line @next/next/no-img-element -- arquivo do próprio computador
  return c.tipo === "imagem" ? <img src={c.url} alt="" loading="lazy" className={`${className} object-cover`} /> : <video src={`${c.url}#t=0.5`} muted preload="metadata" className={`${className} object-cover`} />;
}

function Capa({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- miniatura temporária da Meta/Instagram
  return <img src={src} alt="" className="h-24 w-20 rounded-md object-cover" />;
}

function Conjunto({ s, semOrcamento, botao, marcados, criativos, onMudar, onAd }: { s: ConjuntoRascunho; semOrcamento: boolean; botao?: string; marcados: string[]; criativos: Criativo[]; onMudar: (p: Partial<ConjuntoRascunho>) => void; onAd: (j: number, p: Partial<AnuncioRascunho>) => void }) {
  const o = s.original;
  const total = s.orcamento_total != null || (s.orcamento_diario == null && o?.orcamento_tipo === "total");
  const valor = s.orcamento_total ?? s.orcamento_diario ?? o?.orcamento ?? "";
  const mp = s.mudar_publico;
  const idade = mp?.idade ?? s.publico?.idade ?? o?.idade;
  const local = mp?.local ?? s.publico;
  const cidades = (local?.cidades ?? []).map((c) => (typeof c === "string" ? c : `${c.nome}${c.uf ? `/${c.uf}` : ""}${c.raio_km ? ` +${c.raio_km} km` : ""}`));
  const ponto = local?.pontos?.[0];
  const setPonto = (p: { lat: number; lng: number; raio: number } | null) => {
    const pontos = p ? [{ lat: p.lat, lng: p.lng, raio_km: p.raio }] : [];
    if (s.publico) onMudar({ publico: { ...s.publico, pontos } });
    else if (p || cidades.length) onMudar({ mudar_publico: { ...mp, local: { ...mp?.local, pontos } } });
    else onMudar({ mudar_publico: { ...mp, local: undefined } }); // sem ponto e sem cidade: volta pra localização do original
  };
  // criativo marcado que ainda não virou anúncio: dá pra incluir sem passar pela IA
  const usados = new Set(s.anuncios.flatMap((a) => [a.feed, a.story]));
  const faltam = marcados.filter((m) => !usados.has(m) && criativos.some((c) => c.nome === m));
  const modelo = s.anuncios.find((a) => a.feed);
  const incluir = () =>
    onMudar({ anuncios: [...s.anuncios, ...faltam.map((feed): AnuncioRascunho => ({ feed, botao: modelo?.botao ?? botao, texto: modelo?.texto ?? s.copiar_anuncios?.find((x) => x.texto)?.texto ?? "", titulo: modelo?.titulo ?? "", descricao: modelo?.descricao ?? "", mensagem_whatsapp: modelo?.mensagem_whatsapp }))] });
  const pontoMapa = ponto ? { lat: ponto.lat, lng: ponto.lng, raio: ponto.raio_km ?? 3 } : null;
  return (
    <div className="flex flex-col gap-3 border-t border-zinc-200 pt-4 dark:border-white/10">
      {s.conjunto_id ? <p className="text-sm">No conjunto <b>{s.nome}</b></p> : (
        <div className="flex flex-wrap gap-3">
          <Campo label="Nome do conjunto novo" className="min-w-64 flex-1"><input value={s.nome ?? ""} onChange={(e) => onMudar({ nome: e.target.value })} className={campo} /></Campo>
          {semOrcamento ? null : <Campo label={total ? "Orçamento total" : "Orçamento por dia"}><input type="number" min={1} step="0.01" value={valor} onChange={(e) => onMudar(total ? { orcamento_total: Number(e.target.value), orcamento_diario: undefined } : { orcamento_diario: Number(e.target.value), orcamento_total: undefined })} className={`${campo} w-28`} /></Campo>}
        </div>
      )}
      {s.conjunto_id ? null : (
        <p className="text-sm">
          {o ? <span className="text-zinc-500">Igual a &quot;{o.nome}&quot;. </span> : null}
          {idade ? `${idade[0]} a ${idade[1]} anos` : ""}, {mp?.genero ?? s.publico?.genero ?? o?.genero ?? "todos"} · {[...cidades, ...(ponto ? [`ponto no mapa, raio ${ponto.raio_km ?? 3} km`] : [])].join("; ") || o?.local || "sem localização"}
          {s.publico?.interesses?.length ? ` · interesses: ${s.publico.interesses.map((x) => (typeof x === "string" ? x : x.name)).join(", ")}` : ""}
          {s.inicio ? ` · começa ${s.inicio.split("-").reverse().join("/")}` : ""}
          {s.fim ? ` · termina ${s.fim.split("-").reverse().join("/")}` : ""}
        </p>
      )}
      {pontoMapa ? <Mapa p={pontoMapa} onMudar={setPonto} /> : null}
      {s.copias.map((c) => {
        const i = s.copiar_anuncios!.findIndex((x) => x.id === c.id);
        return (
          <Linha key={c.id} titulo={`${c.nome} (copiado)`} onTirar={() => onMudar({ copias: s.copias.filter((x) => x.id !== c.id), copiar_anuncios: s.copiar_anuncios!.filter((x) => x.id !== c.id) })}
            capa={c.capa ? <Capa src={c.capa} /> : null}>
            {c.editavel ? <Campo label="Legenda"><textarea rows={4} value={s.copiar_anuncios![i]?.texto ?? ""} onChange={(e) => onMudar({ copiar_anuncios: s.copiar_anuncios!.map((x, k) => (k === i ? { ...x, texto: e.target.value } : x)) })} className={area} /></Campo> : <p className="text-sm whitespace-pre-wrap text-zinc-500">{s.copiar_anuncios![i]?.texto || "Usa a legenda do post."}</p>}
          </Linha>
        );
      })}
      {s.anuncios.map((a, j) => (
        <Linha key={j} titulo={a.nome || (a.feed ? `${a.feed}${a.story ? ` + ${a.story} (stories/reels)` : ""}` : "Post do Instagram")} onTirar={() => onMudar({ anuncios: s.anuncios.filter((_, k) => k !== j) })}
          capa={a.feed ? <span className="flex gap-1"><Mini c={criativos.find((x) => x.nome === a.feed)} className="h-24 w-20 rounded-md" />{a.story ? <Mini c={criativos.find((x) => x.nome === a.story)} className="h-24 w-14 rounded-md" /> : null}</span> : a.post_capa ? <Capa src={a.post_capa} /> : null}>
          {a.feed ? (
            <>
              <Campo label="Legenda"><textarea rows={6} value={a.texto ?? ""} onChange={(e) => onAd(j, { texto: e.target.value })} className={area} /></Campo>
              <Campo label="Título"><input value={a.titulo ?? ""} onChange={(e) => onAd(j, { titulo: e.target.value })} className={campo} /></Campo>
              {a.mensagem_whatsapp !== undefined ? <Campo label="Mensagem pronta no WhatsApp"><input value={a.mensagem_whatsapp} onChange={(e) => onAd(j, { mensagem_whatsapp: e.target.value })} className={campo} /></Campo> : null}
            </>
          ) : <p className="text-sm whitespace-pre-wrap text-zinc-500">{a.post_legenda || "Usa a legenda do post."}</p>}
        </Linha>
      ))}
      {faltam.length ? <div><Btn onClick={incluir}>+ Incluir {faltam.length === 1 ? "o criativo marcado" : `os ${faltam.length} criativos marcados`}</Btn></div> : null}
    </div>
  );
}

// O mapa só redesenha quando o ponto muda de verdade (o objeto é recriado a cada tecla digitada nos outros campos).
function Mapa({ p, onMudar }: { p: { lat: number; lng: number; raio: number }; onMudar: (p: { lat: number; lng: number; raio: number } | null) => void }) {
  const [v, setV] = useState(p);
  if (v.lat !== p.lat || v.lng !== p.lng || v.raio !== p.raio) setV(p);
  return <MapaPonto valor={v} onMudar={onMudar} />;
}

function Linha({ titulo, capa, onTirar, children }: { titulo: string; capa: React.ReactNode; onTirar: () => void; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-3 rounded-lg border border-zinc-200 p-3 sm:flex-nowrap dark:border-white/10">
      <div className="shrink-0">{capa}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-2"><span className="text-sm font-medium break-all">{titulo}</span><Btn small onClick={onTirar}>Tirar</Btn></div>
        {children}
      </div>
    </div>
  );
}
