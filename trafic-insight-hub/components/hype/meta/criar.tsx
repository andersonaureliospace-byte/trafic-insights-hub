"use client";

import { useEffect, useRef, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { CriarIA } from "@/components/hype/meta/ia";
import { enviarArquivo } from "@/components/hype/meta/enviar";
import { Previa, Resultado, type Feito } from "@/components/hype/meta/finalizar";
import { api, area, campo, Campo, Erro } from "@/components/hype/meta/base";
import type { Ficha } from "@/components/hype/meta/conta";
import { MapaPonto, type Ponto } from "@/components/hype/meta/mapa";
import type { ConjuntoPlano, Midia, Modelo, Plano, Tipo } from "@/lib/hype/meta-gestor";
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
const TIPOS: Record<Tipo, string> = { whatsapp: "Conversas no WhatsApp", formulario: "Formulário (leads)", visitas_perfil: "Visitas ao perfil", vendas_site: "Vendas no site", trafego_site: "Tráfego pro site", alcance: "Alcance" };
const EVENTOS = { PURCHASE: "Compra", LEAD: "Lead", INITIATED_CHECKOUT: "Checkout iniciado", ADD_TO_CART: "Adição ao carrinho", COMPLETE_REGISTRATION: "Cadastro", CONTACT: "Contato" };
const BOTOES = { "": "Padrão", SHOP_NOW: "Comprar agora", ORDER_NOW: "Pedir agora", LEARN_MORE: "Saiba mais", SIGN_UP: "Cadastre-se", GET_QUOTE: "Obter cotação", APPLY_NOW: "Candidatar-se", CONTACT_US: "Fale conosco", GET_OFFER: "Obter oferta" };
type Onde = "duplicar" | "conjunto" | "campanha" | "nova";
export interface Inicio {
  onde: Onde;
  conjunto: string;
  nome?: string; // nome do conjunto, pra já começar o pedido da IA
}
let seq = 0;
const novo = (): Anuncio => ({ chave: ++seq, nome: "", post: null, midia: null, story: null, texto: "", titulo: "", descricao: "", mensagem: "", ativo: false });

// Com IA (padrão) ou no formulário. Os dois ficam montados: trocar de modo não perde o que você já fez.
export function Criar({ ficha, inicio }: { ficha: Ficha; inicio: Inicio }) {
  const [manual, setManual] = useState(false);
  const [jaManual, setJaManual] = useState(false);
  const pedido = !inicio.nome ? "" : inicio.onde === "conjunto" ? `Coloca os criativos que marquei como anúncio no conjunto "${inicio.nome}". ` : `Duplica o conjunto "${inicio.nome}" com os criativos que marquei. `;
  return (
    <>
      <div className="inline-flex self-start overflow-hidden rounded-lg border border-zinc-300 dark:border-white/10">
        {[false, true].map((m) => (
          <button key={String(m)} aria-pressed={manual === m} onClick={() => { setManual(m); if (m) setJaManual(true); }} className={`px-3 py-1.5 text-sm font-medium ${manual === m ? "bg-blue-600 text-white" : "hover:bg-zinc-100 dark:hover:bg-white/5"}`}>{m ? "Manual" : "Com IA"}</button>
        ))}
      </div>
      <div className={manual ? "hidden" : ""}><CriarIA conta={ficha.conta_id} pedidoInicial={pedido} /></div>
      {jaManual ? <div className={manual ? "" : "hidden"}><CriarManual ficha={ficha} inicio={inicio} /></div> : null}
    </>
  );
}

function CriarManual({ ficha, inicio }: { ficha: Ficha; inicio: Inicio }) {
  const conta = ficha.conta_id;
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [estrutura, setEstrutura] = useState<Estrutura | null>(null);
  const [onde, setOnde] = useState<Onde>(inicio.onde);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [copiar, setCopiar] = useState<Record<string, string>>({}); // anúncio escolhido → legenda
  const [trocarLocal, setTrocarLocal] = useState(false);
  const [ponto, setPonto] = useState<Ponto | null>(null);
  const [verMapa, setVerMapa] = useState(false);
  const [f, setF] = useState({
    tipo: (inicio.onde === "nova" || inicio.onde === "campanha" ? "whatsapp" : "") as Tipo | "", formulario: "", ig: ficha.extra.ig_id, campanhaId: "", conjuntoId: inicio.conjunto, campanha: "", conjunto: "", orcEm: "conjunto", orcTipo: "diario", valor: "", inicio: "", fim: "",
    whatsapp: "", pixel: "", evento: "PURCHASE", link: "", botao: "", idadeMin: "18", idadeMax: "65", genero: "todos", posicoes: "automatico", raio: "", advantage: false,
  });
  const [cidades, setCidades] = useState<Op[]>([]);
  const [interesses, setInteresses] = useState<Op[]>([]);
  const [incluir, setIncluir] = useState<Op[]>([]);
  const [excluir, setExcluir] = useState<Op[]>([]);
  const [publicos, setPublicos] = useState<Op[] | null>(null);
  const [pixels, setPixels] = useState<Op[] | null>(null);
  const [forms, setForms] = useState<{ pagina: string; itens: Op[]; erro: string } | null>(null);
  const [anuncios, setAnuncios] = useState<Anuncio[]>(() => (inicio.onde === "duplicar" ? [] : [novo()]));
  const [enviando, setEnviando] = useState(0);
  const [colado, setColado] = useState("");
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState<"" | "conferir" | "criar">("");
  const [previa, setPrevia] = useState<{ plano: Plano; linhas: string[]; avisos: string[] } | null>(null);
  const [feito, setFeito] = useState<Feito | null>(null);

  useEffect(() => {
    api<{ itens: Perfil[] }>("/api/hype/meta/opcoes?tipo=perfis").then((d) => setPerfis(d.itens)).catch((e: Error) => setErro(e.message));
    api<Estrutura>(`/api/hype/meta/opcoes?tipo=estrutura&conta=${conta}`).then(setEstrutura).catch((e: Error) => setErro(e.message));
    api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=publicos&conta=${conta}`).then((d) => setPublicos(d.itens)).catch(() => setPublicos([]));
    api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=pixels&conta=${conta}`).then((d) => setPixels(d.itens)).catch(() => setPixels([]));
  }, [conta]);

  // Conjunto escolhido: puxa tipo, Instagram, público, orçamento e anúncios dele, pra você só mudar o que quiser
  useEffect(() => {
    if (!f.conjuntoId) return;
    let vivo = true;
    api<{ modelo: Modelo }>(`/api/hype/meta/opcoes?tipo=modelo&conta=${conta}&conjunto=${f.conjuntoId}`)
      .then(({ modelo: m }) => {
        if (!vivo) return;
        setModelo(m);
        setCopiar(Object.fromEntries(m.anuncios.filter((a) => a.ativo).map((a) => [a.id, a.legenda])));
        setPonto(m.ponto);
        setF((x) => ({
          ...x,
          tipo: m.tipo ?? "", // não reconheceu: você escolhe, em vez de o Hub chutar
          formulario: m.formulario ?? "",
          botao: m.botao && m.botao in BOTOES ? m.botao : "",
          ig: m.ig_id ?? x.ig,
          link: m.link || x.link,
          conjunto: m.nome_sugerido,
          valor: m.orcamento ? String(m.orcamento) : "",
          orcTipo: m.orcamento_tipo ?? "diario",
          idadeMin: String(m.idade[0]),
          idadeMax: String(m.idade[1]),
          genero: m.genero,
        }));
      })
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [conta, f.conjuntoId]);

  const pagina = perfis.find((p) => p.ig_id === f.ig)?.page_id ?? "";
  useEffect(() => {
    if (f.tipo !== "formulario" || !pagina) return;
    let vivo = true;
    api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=formularios&pagina=${pagina}`)
      .then((d) => vivo && setForms({ pagina, itens: d.itens, erro: "" }))
      .catch((e: Error) => vivo && setForms({ pagina, itens: [], erro: e.message }));
    return () => {
      vivo = false;
    };
  }, [f.tipo, pagina]);
  const formsPg = forms?.pagina === pagina ? forms : null;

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
  const semLocal = !cidades.length && !ponto;
  const usaConjunto = onde === "conjunto" || onde === "duplicar";
  const carregandoModelo = usaConjunto && !!f.conjuntoId && modelo?.id !== f.conjuntoId;
  const pontos = ponto ? [{ lat: ponto.lat, lng: ponto.lng, raio_km: ponto.raio }] : [];
  const cidadesPlano = cidades.map((c) => ({ key: c.id, nome: c.nome, raio_km: Number(f.raio) || undefined }));

  function montar(): Plano {
    if (!perfil && (onde !== "duplicar" || anuncios.length)) throw new Error("Escolha o Instagram.");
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
    if (!f.tipo && (onde !== "duplicar" || anuncios.length)) throw new Error("Escolha o tipo.");
    if (f.tipo === "formulario" && !f.formulario && anuncios.length) throw new Error("Escolha o formulário.");
    const comum = { conta, tipo: f.tipo as Tipo, formulario: f.formulario || undefined, instagram: perfil?.usuario ?? "", whatsapp: f.whatsapp || undefined, pixel: f.pixel || undefined, evento: f.evento, link: f.link || undefined, inicio: f.inicio || undefined, fim: f.fim || undefined };
    if (onde === "duplicar") {
      if (!modelo || carregandoModelo) throw new Error("Escolha o conjunto pra duplicar.");
      const idade: [number, number] = [Number(f.idadeMin), Number(f.idadeMax)];
      const mudar: NonNullable<ConjuntoPlano["mudar_publico"]> = {};
      if (idade[0] !== modelo.idade[0] || idade[1] !== modelo.idade[1]) mudar.idade = idade;
      if (f.genero !== modelo.genero) mudar.genero = f.genero;
      if (trocarLocal) mudar.local = { cidades: cidadesPlano, pontos };
      if (modelo.orcamento && !(Number(f.valor) > 0)) throw new Error("Informe o orçamento.");
      return {
        ...comum,
        conjuntos: [{ copiar_de: modelo.id, nome: f.conjunto, ...(modelo.orcamento ? orc : {}), mudar_publico: mudar, copiar_anuncios: Object.entries(copiar).map(([id, texto]) => ({ id, texto })), anuncios: ads }],
      };
    }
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
            cidades: cidadesPlano,
            pontos,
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
      setFeito(await api<Feito>("/api/hype/meta/criar", { conta, plano, aplicar: true }));
    } catch (e) {
      setErro((e as Error).message);
    }
    setRodando("");
  }

  const idadeGenero = (
    <>
      <Campo label="Idade"><span className="flex items-center gap-1.5"><input type="number" min={13} max={65} {...txt("idadeMin")} aria-label="Idade mínima" className={`${campo} w-16`} /> a <input type="number" min={13} max={65} {...txt("idadeMax")} aria-label="Idade máxima" className={`${campo} w-16`} /></span></Campo>
      <Campo label="Gênero"><select {...txt("genero")} className={campo}><option value="todos">Todos</option><option value="mulheres">Mulheres</option><option value="homens">Homens</option></select></Campo>
    </>
  );
  const localizacao = (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Buscar label="Cidades" tipo="cidade" valor={cidades} onMudar={lista(setCidades)} />
        <Campo label="Raio em volta da cidade (km)" dica="De 17 a 80. Vazio = só a cidade."><input type="number" min={17} max={80} {...txt("raio")} className={campo} /></Campo>
      </div>
      {verMapa || ponto ? <MapaPonto valor={ponto} onMudar={(p) => { mexeu(); setPonto(p); setVerMapa(true); }} /> : <div><Btn onClick={() => setVerMapa(true)}>Escolher um ponto no mapa</Btn></div>}
    </div>
  );

  return (
    <fieldset disabled={!!rodando} className="flex max-w-4xl flex-col gap-4">
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">Onde criar</h2>
        <div className="flex flex-wrap gap-4 text-sm">
          {([["duplicar", "Duplicar um conjunto e mudar"], ["conjunto", "Só um anúncio em conjunto existente"], ["campanha", "Conjunto do zero"], ["nova", "Campanha do zero"]] as const).map(([v, t]) => (
            <label key={v} className="flex items-center gap-2"><input type="radio" name="onde" checked={onde === v} onChange={() => { mexeu(); setOnde(v); if (v !== "duplicar") setAnuncios((l) => (l.length ? l : [novo()])); }} />{t}</label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Tipo" dica={onde === "nova" ? undefined : usaConjunto ? (modelo && !modelo.tipo ? "Não reconheci o tipo deste conjunto: escolha." : "Vem do conjunto escolhido.") : "Use o mesmo tipo da campanha escolhida."}><select {...txt("tipo")} className={campo}>{f.tipo ? null : <option value="">Escolha…</option>}{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
          <Campo label="Instagram"><select {...txt("ig")} className={campo}><option value="">Escolha…</option>{perfis.map((p) => <option key={p.ig_id} value={p.ig_id}>@{p.usuario}</option>)}</select></Campo>
          {onde === "nova" ? <Campo label="Nome da campanha"><input {...txt("campanha")} placeholder="ENGAJAMENTO | WHATSAPP | JANEIRO" className={campo} /></Campo> : null}
          {onde === "campanha" ? <Campo label="Campanha"><select {...txt("campanhaId")} className={campo}><option value="">{estrutura ? "Escolha…" : "Carregando…"}</option>{estrutura?.campanhas.map((c) => <option key={c.id} value={c.id}>{c.ativa ? "" : "(pausada) "}{c.nome}</option>)}</select></Campo> : null}
          {usaConjunto ? (
            <Campo label={onde === "duplicar" ? "Conjunto pra duplicar" : "Conjunto"} className="order-first sm:col-span-2" dica={carregandoModelo ? "Carregando o conjunto…" : undefined}>
              <select {...txt("conjuntoId")} className={campo}>
                <option value="">{estrutura ? "Escolha…" : "Carregando…"}</option>
                {estrutura?.campanhas.map((c) => {
                  const ss = estrutura.conjuntos.filter((s) => s.campanha === c.id).sort((a, b) => Number(b.ativo) - Number(a.ativo));
                  return ss.length ? <optgroup key={c.id} label={c.nome}>{ss.map((s) => <option key={s.id} value={s.id}>{s.ativo ? "" : "(pausado) "}{s.nome}</option>)}</optgroup> : null;
                })}
              </select>
            </Campo>
          ) : null}
          {f.tipo === "whatsapp" && !usaConjunto ? <Campo label="WhatsApp que recebe" dica="Com 55 e DDD"><input {...txt("whatsapp")} placeholder="5563999999999" className={campo} /></Campo> : null}
          {comLink ? <Campo label="Link"><input {...txt("link")} placeholder="https://…" className={campo} /></Campo> : null}
          {f.tipo === "formulario" ? (
            <Campo label="Formulário" dica={formsPg?.erro ? `Não consegui listar os formulários: ${formsPg.erro}` : usaConjunto && f.formulario && f.formulario === modelo?.formulario ? "O mesmo do conjunto escolhido." : undefined}>
              <select {...txt("formulario")} className={campo}>
                <option value="">{!pagina ? "Escolha o Instagram primeiro" : formsPg ? "Escolha…" : "Carregando…"}</option>
                {f.formulario && !formsPg?.itens.some((x) => x.id === f.formulario) ? <option value={f.formulario}>Formulário atual ({f.formulario})</option> : null}
                {formsPg?.itens.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
              </select>
            </Campo>
          ) : null}
          {comLink || f.tipo === "formulario" ? <Campo label="Botão"><select {...txt("botao")} className={campo}>{Object.entries(BOTOES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo> : null}
          {f.tipo === "vendas_site" && !usaConjunto ? (
            <>
              <Campo label="Pixel"><select {...txt("pixel")} className={campo}><option value="">{pixels ? "Escolha…" : "Carregando…"}</option>{pixels?.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></Campo>
              <Campo label="Evento"><select {...txt("evento")} className={campo}>{Object.entries(EVENTOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
            </>
          ) : null}
        </div>
      </Card>

      {onde === "duplicar" && modelo && !carregandoModelo ? (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="text-sm font-semibold">Conjunto novo</h2>
          <p className="text-xs text-zinc-500">Já vem igual ao original. Mude só o que quiser; interesses, públicos, posicionamentos e destino são copiados.</p>
          <Campo label="Nome"><input {...txt("conjunto")} className={campo} /></Campo>
          <div className="flex flex-wrap items-end gap-3">
            {modelo.orcamento ? <Campo label={modelo.orcamento_tipo === "total" ? "Orçamento total" : "Orçamento por dia"}><input type="number" min={1} step="0.01" {...txt("valor")} className={`${campo} w-28`} /></Campo> : <p className="text-sm text-zinc-500">Usa o orçamento da campanha.</p>}
            {idadeGenero}
            <Campo label="Início (opcional)"><input type="date" {...txt("inicio")} className={campo} /></Campo>
            <Campo label="Fim (opcional)"><input type="date" {...txt("fim")} className={campo} /></Campo>
          </div>
          <div className="text-sm"><span className="text-zinc-500">Localização: </span>{modelo.local || "não informada"}</div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={trocarLocal} onChange={(e) => { mexeu(); setTrocarLocal(e.target.checked); }} /> Trocar a localização</label>
          {trocarLocal ? localizacao : null}
          <h3 className="text-sm font-semibold">Anúncios que vão junto</h3>
          {modelo.anuncios.map((a) => (
            <div key={a.id} className="flex gap-3 rounded-lg border border-zinc-200 p-3 dark:border-white/10">
              <input type="checkbox" aria-label={`Copiar ${a.nome}`} checked={a.id in copiar} onChange={(e) => { mexeu(); const marcar = e.target.checked; setCopiar((x) => { const n = { ...x }; if (marcar) n[a.id] = a.legenda; else delete n[a.id]; return n; }); }} className="mt-1 self-start" />
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura temporária da Meta */}
              {a.capa ? <img src={a.capa} alt="" className="h-16 w-16 shrink-0 rounded-md object-cover" /> : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-sm break-words">{a.nome}{a.ativo ? "" : <span className="text-zinc-500"> (pausado)</span>}</span>
                {a.id in copiar ? (
                  a.editavel ? <Campo label="Legenda"><textarea rows={4} value={copiar[a.id]} onChange={(e) => { mexeu(); setCopiar((x) => ({ ...x, [a.id]: e.target.value })); }} className={area} /></Campo>
                  : <Legenda texto={a.legenda} />
                ) : null}
              </div>
            </div>
          ))}
          {!modelo.anuncios.length ? <p className="text-sm text-zinc-500">O conjunto original não tem anúncios. Adicione um novo abaixo.</p> : null}
        </Card>
      ) : null}

      {onde === "nova" || onde === "campanha" ? (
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
          {localizacao}
          <div className="grid gap-3 sm:grid-cols-2">
            <Buscar label="Interesses (opcional)" tipo="interesse" valor={interesses} onMudar={lista(setInteresses)} />
            <Escolher label="Públicos personalizados" opcoes={publicos} valor={incluir} onMudar={lista(setIncluir)} />
            <Escolher label="Excluir públicos" opcoes={publicos} valor={excluir} onMudar={lista(setExcluir)} />
          </div>
          {semLocal ? <p className="text-xs font-medium text-amber-700 dark:text-amber-300">Sem cidade nem ponto, o anúncio vai pro Brasil inteiro.</p> : null}
          <div className="flex flex-wrap items-end gap-3">
            {idadeGenero}
            <Campo label="Posicionamentos"><select {...txt("posicoes")} className={campo}><option value="automatico">Automático</option><option value="instagram">Só Instagram</option><option value="facebook">Só Facebook</option></select></Campo>
            <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" checked={f.advantage} onChange={(e) => set("advantage", e.target.checked)} /> Advantage+ público</label>
          </div>
        </Card>
      ) : null}

      {anuncios.map((a, i) => (
        <CartaoAnuncio key={a.chave} conta={conta} n={i + 1} a={a} tipo={f.tipo} ig={f.ig} existente={onde === "conjunto"} onMudar={(p) => mudarAd(a.chave, p)} onEnviando={(d) => setEnviando((x) => x + d)} onTirar={anuncios.length > 1 || onde === "duplicar" ? () => { mexeu(); setAnuncios((l) => l.filter((x) => x.chave !== a.chave)); } : undefined} />
      ))}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => { mexeu(); setAnuncios((l) => [...l, novo()]); }} disabled={anuncios.length >= 15}>{onde === "duplicar" ? "+ Incluir anúncio novo" : "+ Outro anúncio"}</Btn>
        <Btn primary onClick={() => void conferir("formulario")} disabled={enviando > 0 || carregandoModelo}>{rodando === "conferir" ? "Conferindo com a Meta…" : enviando ? "Aguardando o arquivo…" : "Conferir"}</Btn>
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
      {previa ? <Previa linhas={previa.linhas} avisos={previa.avisos} onCriar={() => void criar()} /> : null}
      {feito ? <Resultado conta={conta} feito={feito} /> : null}
    </fieldset>
  );
}

function Legenda({ texto }: { texto: string }) {
  return (
    <div className="w-full text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">Legenda do post</span>
      <p className="mt-0.5 max-h-28 overflow-y-auto text-sm break-words whitespace-pre-wrap text-zinc-900 dark:text-zinc-100">{texto || "(sem legenda)"}</p>
      <span className="text-[11px]">O anúncio usa a legenda do Instagram. Pra outra legenda, envie o vídeo ou a imagem como arquivo.</span>
    </div>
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
  // busca sozinha quando você para de digitar
  useEffect(() => {
    if (q.trim().length < 3) return;
    let vivo = true;
    const t = setTimeout(() => {
      api<{ itens: Op[] }>(`/api/hype/meta/opcoes?tipo=${tipo}&q=${encodeURIComponent(q.trim())}`)
        .then(({ itens }) => {
          if (!vivo) return;
          setErro("");
          setRes([...new Map(itens.map((i) => [i.id, i])).values()]);
        })
        .catch((e: Error) => vivo && setErro(e.message));
    }, 400);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [q, tipo]);
  return (
    <div className="flex flex-col gap-1 text-xs text-zinc-500">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
      <Chips valor={valor} onMudar={onMudar} />
      <input value={q} onChange={(e) => { setQ(e.target.value); setRes(null); }} placeholder={valor.length ? "Adicionar outra…" : "Digite pra buscar"} aria-label={`Buscar ${label}`} className={campo} />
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

function CartaoAnuncio({ conta, n, a, tipo, ig, existente, onMudar, onEnviando, onTirar }: { conta: string; n: number; a: Anuncio; tipo: Tipo | ""; ig: string; existente: boolean; onMudar: (p: Partial<Anuncio>) => void; onEnviando: (d: 1 | -1) => void; onTirar?: () => void }) {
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
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- miniatura temporária do Instagram */}
          <img src={a.post.thumbnail_url ?? a.post.media_url} alt="" className="h-24 w-20 shrink-0 rounded-md object-cover" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2"><Legenda texto={a.post.caption ?? ""} /><Btn small onClick={() => onMudar({ post: null })}>Trocar post</Btn></div>
        </div>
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
      {!a.post ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Legenda" dica="Vale pra arquivo enviado. Com post do Instagram, a legenda é a do post." className="sm:col-span-2"><textarea rows={4} value={a.texto} onChange={(e) => onMudar({ texto: e.target.value })} className={area} /></Campo>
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
      const m = await enviarArquivo(conta, file, setEstado, () => vivo.current);
      if (vivo.current) onMudar(m);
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
