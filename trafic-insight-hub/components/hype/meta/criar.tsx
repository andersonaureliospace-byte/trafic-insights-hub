"use client";

import { useEffect, useRef, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { api, area, campo, Campo, Erro } from "@/components/hype/meta/base";
import type { Ficha } from "@/components/hype/meta/conta";
import type { Criados, Midia, Plano, Tipo } from "@/lib/hype/meta-gestor";
import type { Perfil, PostIg } from "@/lib/hype/meta-relatorio";

// Etapa 379: criar campanha, conjunto ou anúncio. Dois passos: Conferir (a Meta valida, nada é criado) e Criar.
interface Op {
  id: string;
  nome: string;
}
interface Estrutura {
  campanhas: Array<Op & { ativa: boolean; cbo: boolean }>;
  conjuntos: Array<Op & { campanha: string; ativo: boolean }>;
}
interface Anuncio {
  chave: number;
  nome: string;
  post: PostIg | null;
  midia: Midia | null;
  story: Midia | null;
  texto: string;
  titulo: string;
  descricao: string;
  mensagem: string;
  ativo: boolean;
}
const TIPOS: Record<Tipo, string> = { whatsapp: "Conversas no WhatsApp", visitas_perfil: "Visitas ao perfil", vendas_site: "Vendas no site", trafego_site: "Tráfego pro site", alcance: "Alcance" };
const EVENTOS = { PURCHASE: "Compra", LEAD: "Lead", INITIATED_CHECKOUT: "Checkout iniciado", ADD_TO_CART: "Adição ao carrinho", COMPLETE_REGISTRATION: "Cadastro", CONTACT: "Contato" };
const BOTOES = { "": "Padrão", SHOP_NOW: "Comprar agora", ORDER_NOW: "Pedir agora", LEARN_MORE: "Saiba mais", SIGN_UP: "Cadastre-se", CONTACT_US: "Fale conosco", GET_OFFER: "Obter oferta" };
let seq = 0;
const novo = (): Anuncio => ({ chave: ++seq, nome: "", post: null, midia: null, story: null, texto: "", titulo: "", descricao: "", mensagem: "", ativo: false });

export function Criar({ ficha }: { ficha: Ficha }) {
  const conta = ficha.conta_id;
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [estrutura, setEstrutura] = useState<Estrutura | null>(null);
  const [onde, setOnde] = useState<"nova" | "campanha" | "conjunto">("nova");
  const [f, setF] = useState({
    tipo: "whatsapp" as Tipo, ig: ficha.extra.ig_id, campanhaId: "", conjuntoId: "", campanha: "", conjunto: "", orcEm: "conjunto", orcTipo: "diario", valor: "", inicio: "", fim: "",
    whatsapp: "", pixel: "", evento: "PURCHASE", link: "", botao: "", idadeMin: "18", idadeMax: "65", genero: "todos", posicoes: "automatico", raio: "", lat: "", lng: "", raioPonto: "3", advantage: false,
  });
  const [cidades, setCidades] = useState<Op[]>([]);
  const [interesses, setInteresses] = useState<Op[]>([]);
  const [incluir, setIncluir] = useState<Op[]>([]);
  const [excluir, setExcluir] = useState<Op[]>([]);
  const [publicos, setPublicos] = useState<Op[] | null>(null);
  const [pixels, setPixels] = useState<Op[] | null>(null);
  const [anuncios, setAnuncios] = useState<Anuncio[]>(() => [novo()]);
  const [enviando, setEnviando] = useState(0);
  const [colado, setColado] = useState("");
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState<"" | "conferir" | "criar">("");
  const [previa, setPrevia] = useState<{ plano: Plano; linhas: string[]; avisos: string[] } | null>(null);
  const [feito, setFeito] = useState<{ criados: Criados; erro_meta: string | null; parcial: boolean } | null>(null);

  useEffect(() => {
    api<{ itens: Perfil[] }>("/api/hype/meta/opcoes?tipo=perfis").then((d) => setPerfis(d.itens)).catch((e: Error) => setErro(e.message));
    api<Estrutura>(`/api/hype/meta/opcoes?tipo=estrutura&conta=${conta}`).then(setEstrutura).catch((e: Error) => setErro(e.message));
    api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=publicos&conta=${conta}`).then((d) => setPublicos(d.itens)).catch(() => setPublicos([]));
    api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=pixels&conta=${conta}`).then((d) => setPixels(d.itens)).catch(() => setPixels([]));
  }, [conta]);

  // Qualquer mudança depois de conferir invalida a conferência: só se cria exatamente o que foi conferido.
  const mexeu = () => setPrevia(null);
  const set = (k: keyof typeof f, v: string | boolean) => {
    mexeu();
    setF((x) => ({ ...x, [k]: v }));
  };
  const txt = (k: keyof typeof f) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => set(k, e.target.value) });
  const mudarAd = (chave: number, p: Partial<Anuncio>) => {
    mexeu();
    setAnuncios((l) => l.map((a) => (a.chave === chave ? { ...a, ...p } : a)));
  };
  const lista = (g: (v: Op[]) => void) => (v: Op[]) => {
    mexeu();
    g(v);
  };

  const perfil = perfis.find((p) => p.ig_id === f.ig);
  const campanha = estrutura?.campanhas.find((c) => c.id === f.campanhaId);
  const cbo = onde === "nova" ? f.orcEm === "campanha" : !!campanha?.cbo;
  const comLink = f.tipo === "vendas_site" || f.tipo === "trafego_site" || f.tipo === "alcance";
  const semLocal = !cidades.length && !(f.lat && f.lng);

  function montar(): Plano {
    if (!perfil) throw new Error("Escolha o Instagram.");
    const orc = f.orcTipo === "diario" ? { orcamento_diario: Number(f.valor) } : { orcamento_total: Number(f.valor) };
    const ads = anuncios.map((a) => ({
      nome: a.nome || undefined,
      ...(a.post ? { post: a.post.id } : a.midia ? { midia: a.story ? { feed: a.midia, story: a.story } : a.midia } : {}),
      texto: a.texto || undefined,
      titulo: a.titulo || undefined,
      descricao: a.descricao || undefined,
      mensagem_whatsapp: a.mensagem || undefined,
      botao: f.botao || undefined,
      ativo: a.ativo,
    }));
    const comum = { conta, tipo: f.tipo, instagram: perfil.usuario, whatsapp: f.whatsapp || undefined, pixel: f.pixel || undefined, evento: f.evento, link: f.link || undefined, inicio: f.inicio || undefined, fim: f.fim || undefined };
    if (onde === "conjunto") {
      if (!f.conjuntoId) throw new Error("Escolha o conjunto.");
      return { ...comum, conjuntos: [{ conjunto_id: f.conjuntoId, anuncios: ads }] };
    }
    if (onde === "campanha" && !f.campanhaId) throw new Error("Escolha a campanha.");
    if (!cbo || onde === "nova") if (!(Number(f.valor) > 0)) throw new Error("Informe o orçamento.");
    return {
      ...comum,
      ...(onde === "nova" ? { campanha: { nome: f.campanha, ...(cbo ? orc : {}) } } : { campanha_id: f.campanhaId }),
      conjuntos: [
        {
          nome: f.conjunto,
          ...(cbo ? {} : orc),
          publico: {
            cidades: cidades.map((c) => ({ key: c.id, nome: c.nome, raio_km: Number(f.raio) || undefined })),
            pontos: f.lat && f.lng ? [{ lat: Number(f.lat.replace(",", ".")), lng: Number(f.lng.replace(",", ".")), raio_km: Number(f.raioPonto) }] : [],
            idade: [Number(f.idadeMin), Number(f.idadeMax)],
            genero: f.genero,
            interesses: interesses.map((i) => ({ id: i.id, name: i.nome })),
            publicos: incluir.map((p) => p.id),
            excluir_publicos: excluir.map((p) => p.id),
            posicionamentos: f.posicoes,
            advantage: f.advantage,
          },
          anuncios: ads,
        },
      ],
    };
  }

  async function conferir(origem: "formulario" | "colado") {
    setErro("");
    setFeito(null);
    setPrevia(null);
    setRodando("conferir");
    try {
      let plano: Plano;
      if (origem === "colado") {
        try {
          plano = JSON.parse(colado) as Plano;
        } catch {
          throw new Error("O plano colado não é um JSON válido.");
        }
      } else plano = montar();
      const d = await api<{ linhas: string[]; avisos: string[] }>("/api/hype/meta/criar", { conta, plano });
      setPrevia({ plano, ...d });
    } catch (e) {
      setErro((e as Error).message);
    }
    setRodando("");
  }
  async function criar() {
    if (!previa) return;
    setErro("");
    setRodando("criar");
    const { plano } = previa;
    setPrevia(null); // um clique, uma criação
    try {
      setFeito(await api<{ criados: Criados; erro_meta: string | null; parcial: boolean }>("/api/hype/meta/criar", { conta, plano, aplicar: true }));
    } catch (e) {
      setErro((e as Error).message);
    }
    setRodando("");
  }

  return (
    <fieldset disabled={!!rodando} className="flex max-w-4xl flex-col gap-4">
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">Onde criar</h2>
        <div className="flex flex-wrap gap-4 text-sm">
          {([["nova", "Campanha nova"], ["campanha", "Conjunto novo em campanha existente"], ["conjunto", "Anúncio em conjunto existente"]] as const).map(([v, t]) => (
            <label key={v} className="flex items-center gap-2"><input type="radio" name="onde" checked={onde === v} onChange={() => { mexeu(); setOnde(v); }} />{t}</label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Tipo" dica={onde === "nova" ? undefined : "Use o mesmo tipo da campanha escolhida."}><select {...txt("tipo")} className={campo}>{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
          <Campo label="Instagram"><select {...txt("ig")} className={campo}><option value="">Escolha…</option>{perfis.map((p) => <option key={p.ig_id} value={p.ig_id}>@{p.usuario}</option>)}</select></Campo>
          {onde === "nova" ? <Campo label="Nome da campanha"><input {...txt("campanha")} placeholder="ENGAJAMENTO | WHATSAPP | JANEIRO" className={campo} /></Campo> : null}
          {onde === "campanha" ? <Campo label="Campanha"><select {...txt("campanhaId")} className={campo}><option value="">{estrutura ? "Escolha…" : "Carregando…"}</option>{estrutura?.campanhas.map((c) => <option key={c.id} value={c.id}>{c.ativa ? "" : "(pausada) "}{c.nome}</option>)}</select></Campo> : null}
          {onde === "conjunto" ? (
            <Campo label="Conjunto">
              <select {...txt("conjuntoId")} className={campo}>
                <option value="">{estrutura ? "Escolha…" : "Carregando…"}</option>
                {estrutura?.campanhas.map((c) => {
                  const ss = estrutura.conjuntos.filter((s) => s.campanha === c.id);
                  return ss.length ? <optgroup key={c.id} label={c.nome}>{ss.map((s) => <option key={s.id} value={s.id}>{s.ativo ? "" : "(pausado) "}{s.nome}</option>)}</optgroup> : null;
                })}
              </select>
            </Campo>
          ) : null}
          {f.tipo === "whatsapp" && onde !== "conjunto" ? <Campo label="WhatsApp que recebe" dica="Com 55 e DDD"><input {...txt("whatsapp")} placeholder="5563999999999" className={campo} /></Campo> : null}
          {comLink ? <Campo label="Link"><input {...txt("link")} placeholder="https://…" className={campo} /></Campo> : null}
          {comLink ? <Campo label="Botão"><select {...txt("botao")} className={campo}>{Object.entries(BOTOES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo> : null}
          {f.tipo === "vendas_site" && onde !== "conjunto" ? (
            <>
              <Campo label="Pixel"><select {...txt("pixel")} className={campo}><option value="">{pixels ? "Escolha…" : "Carregando…"}</option>{pixels?.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></Campo>
              <Campo label="Evento"><select {...txt("evento")} className={campo}>{Object.entries(EVENTOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
            </>
          ) : null}
        </div>
      </Card>

      {onde !== "conjunto" ? (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="text-sm font-semibold">Conjunto</h2>
          <Campo label="Nome do conjunto"><input {...txt("conjunto")} placeholder="ARAGUAÍNA 17 KM | 25 - 55 | ABERTO" className={campo} /></Campo>
          <div className="flex flex-wrap items-end gap-3">
            {onde === "campanha" && cbo ? <p className="text-sm text-zinc-500">Usa o orçamento da campanha.</p> : (
              <>
                {onde === "nova" ? <Campo label="Orçamento fica"><select {...txt("orcEm")} className={campo}><option value="conjunto">No conjunto</option><option value="campanha">Na campanha</option></select></Campo> : null}
                <Campo label="Tipo"><select {...txt("orcTipo")} className={campo}><option value="diario">Por dia</option><option value="total">Total</option></select></Campo>
                <Campo label="Valor"><input type="number" min={1} step="0.01" {...txt("valor")} className={`${campo} w-28`} /></Campo>
              </>
            )}
            <Campo label="Início (opcional)"><input type="date" {...txt("inicio")} className={campo} /></Campo>
            <Campo label={f.orcTipo === "total" ? "Fim" : "Fim (opcional)"}><input type="date" {...txt("fim")} className={campo} /></Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Buscar label="Cidades" tipo="cidade" valor={cidades} onMudar={lista(setCidades)} />
            <Campo label="Raio em volta da cidade (km)" dica="De 17 a 80. Vazio = só a cidade."><input type="number" min={17} max={80} {...txt("raio")} className={campo} /></Campo>
            <Campo label="Ou um ponto no mapa (latitude, longitude, raio em km)" dica="Pra raio menor que 17 km.">
              <span className="flex gap-2"><input {...txt("lat")} placeholder="-7.198995" aria-label="Latitude" className={`${campo} w-28`} /><input {...txt("lng")} placeholder="-48.203552" aria-label="Longitude" className={`${campo} w-28`} /><input type="number" min={1} max={80} {...txt("raioPonto")} aria-label="Raio do ponto em km" className={`${campo} w-16`} /></span>
            </Campo>
            <Buscar label="Interesses (opcional)" tipo="interesse" valor={interesses} onMudar={lista(setInteresses)} />
            <Escolher label="Públicos personalizados" opcoes={publicos} valor={incluir} onMudar={lista(setIncluir)} />
            <Escolher label="Excluir públicos" opcoes={publicos} valor={excluir} onMudar={lista(setExcluir)} />
          </div>
          {semLocal ? <p className="text-xs font-medium text-amber-700 dark:text-amber-300">Sem cidade nem ponto, o anúncio vai pro Brasil inteiro.</p> : null}
          <div className="flex flex-wrap items-end gap-3">
            <Campo label="Idade"><span className="flex items-center gap-1.5"><input type="number" min={13} max={65} {...txt("idadeMin")} aria-label="Idade mínima" className={`${campo} w-16`} /> a <input type="number" min={13} max={65} {...txt("idadeMax")} aria-label="Idade máxima" className={`${campo} w-16`} /></span></Campo>
            <Campo label="Gênero"><select {...txt("genero")} className={campo}><option value="todos">Todos</option><option value="mulheres">Mulheres</option><option value="homens">Homens</option></select></Campo>
            <Campo label="Posicionamentos"><select {...txt("posicoes")} className={campo}><option value="automatico">Automático</option><option value="instagram">Só Instagram</option><option value="facebook">Só Facebook</option></select></Campo>
            <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" checked={f.advantage} onChange={(e) => set("advantage", e.target.checked)} /> Advantage+ público</label>
          </div>
        </Card>
      ) : null}

      {anuncios.map((a, i) => (
        <CartaoAnuncio key={a.chave} conta={conta} n={i + 1} a={a} tipo={f.tipo} ig={f.ig} existente={onde === "conjunto"} onMudar={(p) => mudarAd(a.chave, p)} onEnviando={(d) => setEnviando((x) => x + d)} onTirar={anuncios.length > 1 ? () => { mexeu(); setAnuncios((l) => l.filter((x) => x.chave !== a.chave)); } : undefined} />
      ))}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => { mexeu(); setAnuncios((l) => [...l, novo()]); }} disabled={anuncios.length >= 15}>+ Outro anúncio</Btn>
        <Btn primary onClick={() => void conferir("formulario")} disabled={enviando > 0}>{rodando === "conferir" ? "Conferindo com a Meta…" : enviando ? "Aguardando o arquivo…" : "Conferir"}</Btn>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-500">Colar um plano pronto (JSON do Claude)</summary>
        <div className="mt-2 flex flex-col gap-2">
          <textarea rows={8} value={colado} onChange={(e) => { mexeu(); setColado(e.target.value); }} aria-label="Plano em JSON" className={`${area} font-mono text-xs`} />
          <div><Btn onClick={() => void conferir("colado")} disabled={!colado.trim()}>Conferir plano colado</Btn></div>
        </div>
      </details>

      <Erro>{erro}</Erro>
      {rodando === "criar" ? <p className="text-sm">Criando na Meta… não feche a tela.</p> : null}
      {previa ? (
        <Card className="flex flex-col gap-3 border-blue-500/50 p-4">
          <h2 className="text-sm font-semibold">A Meta aceitou. Vai ser criado:</h2>
          <pre className="text-sm break-words whitespace-pre-wrap">{previa.linhas.join("\n")}</pre>
          {previa.avisos.map((x) => <p key={x} className="text-sm font-medium text-amber-700 dark:text-amber-300">{x}</p>)}
          <p className="text-xs text-zinc-500">{previa.linhas.some((l) => l.includes("JÁ NASCE ATIVO")) ? "Os anúncios marcados já começam a rodar; o resto nasce pausado." : "Tudo nasce pausado. Pra ligar, use a aba Desempenho com \"Mostrar pausados\"."}</p>
          <div><Btn primary onClick={() => void criar()}>Criar na Meta</Btn></div>
        </Card>
      ) : null}
      {feito ? (
        <Card className="flex flex-col gap-2 p-4 text-sm">
          {feito.erro_meta ? <Erro>{feito.parcial ? "Parou no meio: " : "Nada foi criado: "}{feito.erro_meta}</Erro> : <p className="font-semibold text-emerald-700 dark:text-emerald-400">Criado.</p>}
          {feito.criados.campanha && (feito.parcial || !feito.erro_meta) ? (
            <p>
              {feito.criados.conjuntos.length} conjunto(s) e {feito.criados.anuncios.length} anúncio(s).{" "}
              <a className="text-blue-700 hover:underline dark:text-blue-300" target="_blank" rel="noreferrer" href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${conta}&selected_campaign_ids=${feito.criados.campanha}`}>Conferir no Gerenciador ↗</a>
            </p>
          ) : null}
          {feito.parcial ? <p className="text-amber-700 dark:text-amber-300">Antes de criar de novo, apague ou complete o que já entrou, pra não duplicar.</p> : null}
        </Card>
      ) : null}
    </fieldset>
  );
}

function Chips({ valor, onMudar }: { valor: Op[]; onMudar: (v: Op[]) => void }) {
  return valor.length ? (
    <span className="flex flex-wrap gap-1.5">
      {valor.map((v) => (
        <button key={v.id} type="button" title="Tirar" onClick={() => onMudar(valor.filter((x) => x.id !== v.id))} className="rounded-md bg-blue-600/10 px-2 py-0.5 text-xs text-blue-700 dark:text-blue-300">{v.nome} ×</button>
      ))}
    </span>
  ) : null;
}

function Buscar({ label, tipo, valor, onMudar }: { label: string; tipo: "cidade" | "interesse"; valor: Op[]; onMudar: (v: Op[]) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Op[] | null>(null);
  const [erro, setErro] = useState("");
  async function buscar() {
    setErro("");
    try {
      const { itens } = await api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=${tipo}&q=${encodeURIComponent(q)}`);
      setRes([...new Map(itens.map((i) => [i.id, i])).values()]);
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  return (
    <div className="flex flex-col gap-1 text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      <Chips valor={valor} onMudar={onMudar} />
      <span className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void buscar(); } }} aria-label={`Buscar ${label}`} className={`${campo} min-w-0 flex-1`} />
        <Btn onClick={() => void buscar()} disabled={q.trim().length < 2}>Buscar</Btn>
      </span>
      <Erro>{erro}</Erro>
      {res ? (
        <div className="max-h-40 overflow-y-auto rounded-lg border border-zinc-200 dark:border-white/10">
          {res.map((r) => <button key={r.id} type="button" onClick={() => { if (!valor.some((v) => v.id === r.id)) onMudar([...valor, r]); setRes(null); setQ(""); }} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-white/5">{r.nome}</button>)}
          {!res.length ? <p className="p-2">Nada encontrado{tipo === "interesse" ? ". A busca funciona melhor em inglês." : "."}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function Escolher({ label, opcoes, valor, onMudar }: { label: string; opcoes: Op[] | null; valor: Op[]; onMudar: (v: Op[]) => void }) {
  return (
    <div className="flex flex-col gap-1 text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      <Chips valor={valor} onMudar={onMudar} />
      <select value="" aria-label={label} onChange={(e) => { const o = opcoes?.find((x) => x.id === e.target.value); if (o) onMudar([...valor, o]); }} className={campo}>
        <option value="">{opcoes ? (opcoes.length ? "Adicionar…" : "Nenhum público na conta") : "Carregando…"}</option>
        {opcoes?.filter((o) => !valor.some((v) => v.id === o.id)).map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </div>
  );
}

function CartaoAnuncio({ conta, n, a, tipo, ig, existente, onMudar, onEnviando, onTirar }: { conta: string; n: number; a: Anuncio; tipo: Tipo; ig: string; existente: boolean; onMudar: (p: Partial<Anuncio>) => void; onEnviando: (d: 1 | -1) => void; onTirar?: () => void }) {
  const [posts, setPosts] = useState<PostIg[] | null>(null);
  const [erro, setErro] = useState("");
  async function verPosts() {
    setErro("");
    try {
      setPosts((await api<{ itens: PostIg[] }>(`/api/hype/meta/opcoes?tipo=posts&ig=${ig}`)).itens);
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Anúncio {n}</h2>{onTirar ? <Btn small onClick={onTirar}>Tirar</Btn> : null}</div>
      <Campo label="Nome (opcional)" dica="Vazio = sai do arquivo, no padrão FORMATO | TEMA | DD/MM"><input value={a.nome} onChange={(e) => onMudar({ nome: e.target.value })} className={campo} /></Campo>
      {a.post ? (
        <div className="flex items-center gap-3 text-sm"><span className="min-w-0 truncate">Post: {(a.post.caption ?? a.post.permalink ?? a.post.id).slice(0, 90)}</span><Btn small onClick={() => onMudar({ post: null })}>Trocar</Btn></div>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          {!a.midia ? <Btn onClick={() => void verPosts()} disabled={!ig} title={ig ? undefined : "Escolha o Instagram primeiro"}>Usar post do Instagram</Btn> : null}
          <Arquivo conta={conta} rotulo={a.midia ? "Arquivo do feed" : "Ou enviar arquivo"} valor={a.midia} onMudar={(m) => { setPosts(null); onMudar({ midia: m, ...(m ? {} : { story: null }) }); }} onEnviando={onEnviando} />
          {a.midia ? <Arquivo conta={conta} rotulo="Versão vertical pra stories/reels (opcional)" valor={a.story} onMudar={(m) => onMudar({ story: m })} onEnviando={onEnviando} /> : null}
        </div>
      )}
      <Erro>{erro}</Erro>
      {posts && !a.post ? (
        <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-6">
          {posts.map((p) => (
            <button key={p.id} type="button" title={p.caption} onClick={() => { onMudar({ post: p }); setPosts(null); }} className="overflow-hidden rounded-lg border border-zinc-200 text-left hover:border-blue-500 dark:border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura temporária do Instagram */}
              <img src={p.thumbnail_url ?? p.media_url} alt={(p.caption ?? "Post").slice(0, 60)} className="aspect-[4/5] w-full object-cover" />
              <span className="block truncate px-1.5 py-1 text-[11px] text-zinc-500">{p.timestamp?.slice(8, 10)}/{p.timestamp?.slice(5, 7)} · {p.media_type === "VIDEO" ? "vídeo" : p.media_type === "CAROUSEL_ALBUM" ? "carrossel" : "imagem"}</span>
            </button>
          ))}
        </div>
      ) : null}
      {a.midia ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Texto" className="sm:col-span-2"><textarea rows={4} value={a.texto} onChange={(e) => onMudar({ texto: e.target.value })} className={area} /></Campo>
          <Campo label="Título"><input value={a.titulo} onChange={(e) => onMudar({ titulo: e.target.value })} className={campo} /></Campo>
          <Campo label="Descrição"><input value={a.descricao} onChange={(e) => onMudar({ descricao: e.target.value })} className={campo} /></Campo>
          {tipo === "whatsapp" ? <Campo label="Mensagem pronta no WhatsApp" className="sm:col-span-2"><input value={a.mensagem} onChange={(e) => onMudar({ mensagem: e.target.value })} placeholder="Olá! Quero agendar minha avaliação." className={campo} /></Campo> : null}
        </div>
      ) : null}
      {existente ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={a.ativo} onChange={(e) => onMudar({ ativo: e.target.checked })} /> Já criar ativo (começa a rodar na hora)</label> : null}
    </Card>
  );
}

function Arquivo({ conta, rotulo, valor, onMudar, onEnviando }: { conta: string; rotulo: string; valor: Midia | null; onMudar: (m: Midia | null) => void; onEnviando: (d: 1 | -1) => void }) {
  const [estado, setEstado] = useState("");
  const [erro, setErro] = useState("");
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);
  async function enviar(file: File) {
    setErro("");
    onEnviando(1);
    try {
      setEstado("Enviando…");
      const u = await api<{ upload_url: string; path: string }>("/api/hype/meta/midia", { acao: "upload", nome: file.name, bytes: file.size });
      const r = await fetch(u.upload_url, { method: "PUT", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
      if (!r.ok) throw new Error(`Não consegui subir o arquivo (${r.status}).`);
      setEstado("Mandando pra Meta…");
      const d = await api<{ midia: Midia; pronto: boolean }>("/api/hype/meta/midia", { acao: "enviar", conta, path: u.path, nome: file.name });
      if (!d.pronto) {
        const ate = Date.now() + 10 * 60_000;
        for (;;) {
          setEstado("A Meta está processando o vídeo…");
          await new Promise((ok) => setTimeout(ok, 5000));
          if (!vivo.current) return;
          if (Date.now() > ate) throw new Error("O vídeo demorou demais pra processar. Tente de novo mais tarde.");
          const s = await api<{ pronto: boolean; capa?: string | null }>(`/api/hype/meta/midia?video=${d.midia.id}&path=${encodeURIComponent(u.path)}`);
          if (s.pronto) {
            if (s.capa) d.midia.capa = s.capa;
            break;
          }
        }
      }
      if (vivo.current) onMudar(d.midia);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEstado("");
      onEnviando(-1);
    }
  }
  return (
    <div className="flex flex-col gap-1 text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{rotulo}</span>
      {valor ? (
        <span className="flex items-center gap-2 text-sm text-zinc-900 dark:text-zinc-100">✓ {valor.arquivo} <Btn small onClick={() => onMudar(null)}>Tirar</Btn></span>
      ) : estado ? <span className="text-sm">{estado}</span> : (
        <input type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime" aria-label={rotulo} onChange={(e) => { const x = e.target.files?.[0]; if (x) void enviar(x); }} className="text-sm" />
      )}
      <Erro>{erro}</Erro>
    </div>
  );
}
