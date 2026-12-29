// Etapa 379: alterar e criar campanhas da HYPE (gestor.py). Toda função tem dois passos: simular (devolve o resumo) e aplicar.
// O que é criado nasce PAUSADO, como no sistema antigo.

import { gravar, idMeta, ler, listar, montarCred, type MetaCred } from "@/lib/hype/meta-api";
import { num } from "@/lib/hype/meta-resultados";
import { perfis, postsInstagram, type Perfil } from "@/lib/hype/meta-relatorio";
import type { Nivel } from "@/lib/hype/meta-contas";

const NOME: Record<Nivel, string> = { campaign: "campanha", adset: "conjunto", ad: "anúncio" };
const reais = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const centavos = (v: unknown) => Math.round(num(v) * 100);

export interface PedidoAcao {
  acao: "status" | "orcamento" | "duplicar" | "editar" | "publico_aberto" | "expansao_off";
  id: string;
  nivel: Nivel;
  ligar?: boolean;
  valor?: number;
  nome?: string;
  inicio?: string;
  fim?: string;
  para?: string; // conjunto de destino (duplicar anúncio)
  sem_anuncios?: boolean;
}
export interface Preparada {
  resumo: string;
  avisos: string[];
  detalhes: Record<string, unknown>;
  aplicar: () => Promise<{ novo?: string }>;
}

type Targeting = Record<string, unknown> & { geo_locations?: Record<string, unknown> };
// A Meta não aceita de volta campos só de leitura do público.
export function limparTargeting(t: Targeting): Targeting {
  const c = structuredClone(t);
  delete c.age_range;
  for (const k of Object.keys(c)) if (k.startsWith("effective_")) delete c[k];
  // a leitura devolve "explore_home" sozinho, mas a gravação exige "explore" junto
  const ig = c.instagram_positions;
  if (Array.isArray(ig) && ig.includes("explore_home") && !ig.includes("explore")) c.instagram_positions = [...ig, "explore"];
  return c;
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const dataMeta = (d: string | undefined, fim = false): string | undefined => {
  if (!d) return undefined;
  if (!DATA.test(d)) throw new Error(`Data inválida: ${d}`);
  return `${d}T${fim ? "23:59:00" : "00:00:00"}-0300`;
};

async function donoDe(cred: MetaCred, id: string, conta: string, campos: string): Promise<Record<string, unknown> & { name?: string }> {
  const o = await ler<Record<string, unknown> & { account_id?: string; name?: string }>(cred, idMeta(id), { fields: `name,account_id,${campos}` });
  if (o.account_id !== conta) throw new Error("Esse item não pertence a esta conta.");
  return o;
}

export async function prepararAcao(cred: MetaCred, conta: string, p: PedidoAcao): Promise<Preparada> {
  const id = idMeta(p.id);
  if (!(p.nivel in NOME)) throw new Error("Nível inválido.");
  const rot = NOME[p.nivel];

  if (p.acao === "status") {
    const o = await donoDe(cred, id, conta, "status");
    const novo = p.ligar ? "ACTIVE" : "PAUSED";
    return {
      resumo: `${p.ligar ? "Ativar" : "Pausar"} ${rot} "${o.name}"`,
      avisos: o.status === novo ? [`Já está ${p.ligar ? "ativo" : "pausado"}.`] : [],
      detalhes: { antes: o.status, depois: novo },
      aplicar: async () => (await gravar(cred, id, { status: novo }), {}),
    };
  }

  if (p.acao === "orcamento") {
    if (p.nivel === "ad") throw new Error("Anúncio não tem orçamento.");
    const valor = Math.round(num(p.valor) * 100) / 100;
    if (valor <= 0) throw new Error("Informe um valor maior que zero.");
    const o = await donoDe(cred, id, conta, "daily_budget,lifetime_budget");
    const tipo = num(o.lifetime_budget) > 0 && !num(o.daily_budget) ? "lifetime_budget" : "daily_budget";
    const atual = num(o[tipo]) / 100;
    if (!atual) throw new Error(`"${o.name}" não tem orçamento próprio: ele está ${p.nivel === "adset" ? "na campanha" : "nos conjuntos"}.`);
    const v = ((valor - atual) / atual) * 100;
    return {
      resumo: `Orçamento ${tipo === "daily_budget" ? "diário" : "total"} de "${o.name}": ${reais(atual)} → ${reais(valor)} (${v >= 0 ? "+" : ""}${v.toFixed(0)}%)`,
      avisos: Math.abs(v) > 20.5 ? ["Mudança acima de 20% pode jogar o conjunto de volta pra fase de aprendizado."] : [],
      detalhes: { tipo, antes: atual, depois: valor },
      aplicar: async () => (await gravar(cred, id, { [tipo]: centavos(valor) }), {}),
    };
  }

  if (p.acao === "duplicar") {
    const o = await donoDe(cred, id, conta, "status");
    const nome = p.nome?.trim();
    let destino: { id: string; name?: string } | null = null;
    if (p.para) {
      if (p.nivel !== "ad") throw new Error("Destino só vale pra anúncio.");
      destino = { id: idMeta(p.para), name: (await donoDe(cred, p.para, conta, "optimization_goal")).name };
    }
    const params: Record<string, string | boolean | object> = { status_option: "PAUSED" };
    if (p.nivel !== "ad") {
      params.deep_copy = !p.sem_anuncios;
      params.rename_options = { rename_strategy: "NO_RENAME" };
    }
    if (destino) params.adset_id = destino.id;
    return {
      resumo: `Duplicar ${rot} "${o.name}"${destino ? ` pra dentro de "${destino.name}"` : ""}${nome ? `, com o nome "${nome}"` : ""}. A cópia nasce pausada.`,
      avisos: p.nivel !== "ad" && p.sem_anuncios ? ["Copia sem os anúncios."] : [],
      detalhes: { origem: id, para: destino?.id ?? null },
      aplicar: async () => {
        const r = await gravar<{ copied_campaign_id?: string; copied_adset_id?: string; copied_ad_id?: string }>(cred, `${id}/copies`, params);
        const novo = r.copied_campaign_id ?? r.copied_adset_id ?? r.copied_ad_id;
        if (nome && novo) await gravar(cred, novo, { name: nome });
        return { novo };
      },
    };
  }

  if (p.acao === "editar") {
    const o = await donoDe(cred, id, conta, "status");
    const mudar: Record<string, string> = {};
    if (p.nome?.trim() && p.nome.trim() !== o.name) mudar.name = p.nome.trim();
    if (p.nivel === "adset") {
      const [i, f] = [dataMeta(p.inicio), dataMeta(p.fim, true)];
      if (i) mudar.start_time = i;
      if (f) mudar.end_time = f;
    }
    if (!Object.keys(mudar).length) throw new Error("Nada pra mudar.");
    return {
      resumo: `Editar ${rot} "${o.name}": ${[mudar.name && `nome "${mudar.name}"`, mudar.start_time && `início ${p.inicio}`, mudar.end_time && `fim ${p.fim}`].filter(Boolean).join(", ")}`,
      avisos: [],
      detalhes: { antes: o.name, ...mudar },
      aplicar: async () => (await gravar(cred, id, mudar), {}),
    };
  }

  if (p.nivel !== "adset") throw new Error("Essa ação é só pra conjunto.");
  const o = await donoDe(cred, id, conta, "targeting");
  const t = limparTargeting((o.targeting ?? {}) as Targeting);

  if (p.acao === "expansao_off") {
    t.geo_locations = { ...(t.geo_locations ?? {}), location_expansion: { expand_locations: 0 } };
    return { resumo: `Desligar a expansão de localização de "${o.name}"`, avisos: [], detalhes: {}, aplicar: async () => (await gravar(cred, id, { targeting: t }), {}) };
  }

  if (p.acao !== "publico_aberto") throw new Error("Ação desconhecida.");
  const tirar: Array<[string, string]> = [
    ["custom_audiences", "públicos personalizados"],
    ["excluded_custom_audiences", "públicos excluídos"],
    ["flexible_spec", "interesses e comportamentos"],
    ["exclusions", "exclusões de interesse"],
  ];
  const tem = (v: unknown) => (Array.isArray(v) ? v.length > 0 : !!v);
  const removidos = tirar.filter(([k]) => tem(t[k])).map(([, n]) => n);
  if (!removidos.length) throw new Error("Esse conjunto já está com público aberto.");
  for (const [k] of tirar) delete t[k];
  delete t.targeting_relaxation_types;
  return {
    resumo: `Abrir o público de "${o.name}": tira ${removidos.join(", ")}. Localização, idade, gênero e posicionamentos ficam.`,
    avisos: [],
    detalhes: { removidos, antes: o.targeting },
    aplicar: async () => (await gravar(cred, id, { targeting: t }), {}),
  };
}

// ------------------------------------------------------------------ criar a partir de um plano (mesmo formato JSON do meta_anderson)

export type Tipo = "formulario" | "visitas_perfil" | "whatsapp" | "vendas_site" | "trafego_site" | "alcance";
// Visitas ao perfil pela API só é liberado como Tráfego + VISIT_INSTAGRAM_PROFILE.
const PRESETS: Record<Tipo, { objetivo: string; otimizacao: string; destino: string | null; botao: string }> = {
  formulario: { objetivo: "OUTCOME_LEADS", otimizacao: "LEAD_GENERATION", destino: "ON_AD", botao: "SIGN_UP" },
  visitas_perfil: { objetivo: "OUTCOME_TRAFFIC", otimizacao: "VISIT_INSTAGRAM_PROFILE", destino: "INSTAGRAM_PROFILE", botao: "VIEW_INSTAGRAM_PROFILE" },
  whatsapp: { objetivo: "OUTCOME_ENGAGEMENT", otimizacao: "CONVERSATIONS", destino: "WHATSAPP", botao: "WHATSAPP_MESSAGE" },
  vendas_site: { objetivo: "OUTCOME_SALES", otimizacao: "OFFSITE_CONVERSIONS", destino: null, botao: "SHOP_NOW" },
  trafego_site: { objetivo: "OUTCOME_TRAFFIC", otimizacao: "LANDING_PAGE_VIEWS", destino: "WEBSITE", botao: "LEARN_MORE" },
  alcance: { objetivo: "OUTCOME_AWARENESS", otimizacao: "REACH", destino: null, botao: "LEARN_MORE" },
};

export interface Midia {
  tipo: "imagem" | "video";
  hash?: string;
  id?: string;
  capa?: string;
  arquivo?: string; // nome original, pro nome automático do anúncio
}
export interface Publico {
  cidades?: Array<string | { nome?: string; uf?: string; key?: string; raio_km?: number }>;
  estados?: Array<{ key: string; nome?: string }>;
  pontos?: Array<{ lat: number; lng: number; raio_km?: number }>;
  idiomas?: number[];
  idade?: [number, number];
  genero?: string;
  interesses?: Array<string | { id: string; name?: string }>;
  publicos?: string[];
  excluir_publicos?: string[];
  tipos_local?: string[];
  advantage?: boolean;
  posicionamentos?: string | Record<string, unknown>;
  extra?: Record<string, unknown>;
}
export interface AnuncioPlano {
  nome?: string;
  post?: string;
  midia?: Midia | { feed: Midia; story: Midia } | string;
  texto?: string;
  titulo?: string;
  descricao?: string;
  link?: string;
  botao?: string;
  mensagem_whatsapp?: string;
  ativo?: boolean;
}
export interface ConjuntoPlano {
  conjunto_id?: string;
  // Duplicar com alterações: cria um conjunto igual a este, mudando só o que vier preenchido.
  copiar_de?: string;
  copiar_anuncios?: Array<{ id: string; texto?: string }>; // texto = legenda nova (mesma mídia)
  mudar_publico?: { idade?: [number, number]; genero?: string; local?: Pick<Publico, "cidades" | "pontos"> };
  nome?: string;
  orcamento_diario?: number;
  orcamento_total?: number;
  otimizacao?: string;
  destino?: string;
  inicio?: string;
  fim?: string;
  publico?: Publico;
  anuncios?: AnuncioPlano[];
}
export interface Plano {
  conta?: string;
  tipo: Tipo;
  instagram: string;
  whatsapp?: string;
  formulario?: string; // ID do formulário instantâneo
  pixel?: string;
  evento?: string;
  link?: string;
  inicio?: string;
  fim?: string;
  campanha?: { nome: string; orcamento_diario?: number; orcamento_total?: number; objetivo?: string; categorias_especiais?: string[] };
  campanha_id?: string;
  conjuntos: ConjuntoPlano[];
}

export async function buscarCidades(cred: MetaCred, q: string) {
  const r = await ler<{ data?: Array<{ key: string; name: string; region?: string }> }>(cred, "search", { type: "adgeolocation", location_types: ["city"], q, country_code: "BR", limit: 10 });
  return r.data ?? [];
}
export async function buscarInteresses(cred: MetaCred, q: string) {
  type I = { id: string; name: string; audience_size_lower_bound?: number; audience_size_upper_bound?: number };
  const busca = async (t: string, limit: number) => (await ler<{ data?: I[] }>(cred, "search", { type: "adinterest", q: t, locale: "pt_BR", limit })).data ?? [];
  const res = await busca(q, 10);
  const simples = q.replace(/\s*\(.*?\)\s*/g, " ").trim(); // "Cuidados com a pele (cosméticos)": busca sem o parêntese
  return simples && simples !== q ? [...res, ...(await busca(simples, 25))] : res;
}
export const publicosDaConta = (cred: MetaCred, conta: string) => listar<{ id: string; name?: string; subtype?: string }>(cred, `act_${conta}/customaudiences`, { fields: "name,subtype", limit: 200 });

const igual = (a: string | undefined, b: string) => (a ?? "").toLowerCase() === b.toLowerCase();

async function montarPublico(cred: MetaCred, conta: string, pub: Publico = {}, cache: { publicos?: Awaited<ReturnType<typeof publicosDaConta>> }) {
  const geo: Record<string, unknown> = { location_types: pub.tipos_local ?? ["home", "recent"] };
  const nomes: string[] = [];
  const cidades: object[] = [];
  for (const c0 of pub.cidades ?? []) {
    const c = typeof c0 === "string" ? { nome: c0 } : c0;
    let key = "key" in c && c.key ? String(c.key) : "";
    let rot = c.nome ?? key;
    if (!key) {
      let res = await buscarCidades(cred, c.nome ?? "");
      const uf = "uf" in c ? c.uf?.toLowerCase() : undefined;
      if (uf) {
        const f = res.filter((r) => (r.region ?? "").toLowerCase().includes(uf));
        if (f.length) res = f;
      }
      const a = res.find((r) => igual(r.name, c.nome ?? "")) ?? res[0];
      if (!a) throw new Error(`Cidade não encontrada: ${c.nome}`);
      key = String(a.key);
      rot = `${a.name}/${a.region ?? ""}`;
    }
    const raio = "raio_km" in c ? num(c.raio_km) : 0;
    if (raio && (raio < 17 || raio > 80)) throw new Error(`Raio de cidade precisa ser entre 17 e 80 km (${rot}). Pra raio menor, use um ponto com latitude e longitude.`);
    cidades.push(raio ? { key, radius: raio, distance_unit: "kilometer" } : { key });
    nomes.push(raio ? `${rot} +${raio} km` : rot);
  }
  if (cidades.length) geo.cities = cidades;
  if (pub.pontos?.length) {
    geo.custom_locations = pub.pontos.map((p) => {
      const [lat, lng, raio] = [Number(p.lat), Number(p.lng), num(p.raio_km) || 3];
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) throw new Error("Latitude/longitude do ponto inválida.");
      nomes.push(`ponto ${lat}, ${lng} raio ${raio} km`);
      return { latitude: lat, longitude: lng, radius: raio, distance_unit: "kilometer" };
    });
  }
  if (pub.estados?.length) {
    geo.regions = pub.estados.map((e) => ({ key: String(e.key) }));
    nomes.push(...pub.estados.map((e) => e.nome ?? String(e.key)));
  }
  const avisos: string[] = [];
  if (!nomes.length) {
    geo.countries = ["BR"];
    nomes.push("BRASIL INTEIRO");
    avisos.push("Sem cidade, estado ou ponto: vai anunciar pro Brasil inteiro.");
  }
  const [min, max] = pub.idade ?? [18, 65];
  if (!(min >= 13 && max <= 65 && min <= max)) throw new Error("Idade precisa ficar entre 13 e 65.");
  const genero = (pub.genero || "todos").toLowerCase();
  const t: Record<string, unknown> = { geo_locations: geo, age_min: Math.trunc(min), age_max: Math.trunc(max) };
  if (genero.startsWith("mulher")) t.genders = [2];
  else if (genero.startsWith("homem") || genero.startsWith("homens")) t.genders = [1];
  if (pub.idiomas?.length) t.locales = pub.idiomas.map(Number);

  const interesses: Array<{ id: string; name: string }> = [];
  for (const i of pub.interesses ?? []) {
    if (typeof i !== "string") {
      interesses.push({ id: String(i.id), name: i.name ?? "" });
      continue;
    }
    const res = await buscarInteresses(cred, i);
    const a = res.find((r) => igual(r.name, i)) ?? res[0];
    if (!a) throw new Error(`Interesse não encontrado: ${i}. A busca funciona melhor em inglês (ex.: skincare).`);
    interesses.push({ id: a.id, name: a.name });
  }
  if (interesses.length) t.flexible_spec = [{ interests: interesses }];

  const resolver = async (lista?: string[]) => {
    if (!lista?.length) return [];
    cache.publicos ??= await publicosDaConta(cred, conta);
    return lista.map((ref) => {
      const a = cache.publicos!.find((p) => p.id === String(ref) || igual(p.name, String(ref))) ?? cache.publicos!.find((p) => (p.name ?? "").toLowerCase().includes(String(ref).toLowerCase()));
      if (!a) throw new Error(`Público personalizado não encontrado: ${ref}`);
      return { id: a.id, name: a.name ?? "" };
    });
  };
  const incluir = await resolver(pub.publicos);
  const excluir = await resolver(pub.excluir_publicos);
  if (incluir.length) t.custom_audiences = incluir;
  if (excluir.length) t.excluded_custom_audiences = excluir;
  t.targeting_automation = { advantage_audience: pub.advantage ? 1 : 0 };

  const pos = pub.posicionamentos ?? "automatico";
  if (pos === "instagram") Object.assign(t, { publisher_platforms: ["instagram"], instagram_positions: ["stream", "story", "reels", "explore"] });
  else if (pos === "facebook") t.publisher_platforms = ["facebook"];
  else if (typeof pos === "object") Object.assign(t, pos);
  Object.assign(t, pub.extra ?? {});

  const resumo = [
    nomes.join("; "),
    `${t.age_min} a ${t.age_max} anos`,
    genero,
    interesses.length ? `interesses: ${interesses.map((i) => i.name).join(", ")}` : "",
    incluir.length ? `públicos: ${incluir.map((i) => i.name).join(", ")}` : "",
    excluir.length ? `excluindo: ${excluir.map((i) => i.name).join(", ")}` : "",
    pub.idiomas?.length ? `idiomas: ${pub.idiomas.join(", ")}` : "",
    `posicionamento ${typeof pos === "string" ? pos.replace("automatico", "automático") : "personalizado"}`,
    pub.advantage ? "Advantage+ público ligado" : "",
  ].filter(Boolean).join(" · ");
  return { targeting: t, resumo, avisos };
}

type Preset = (typeof PRESETS)[Tipo];

// ------------------------------------------------------------------ conjunto modelo (duplicar com alterações)

interface SpecCriativo {
  link_data?: Record<string, unknown>;
  video_data?: Record<string, unknown>;
  [k: string]: unknown;
}
interface AdModelo {
  id: string;
  name?: string;
  status?: string;
  effective_status?: string;
  tracking_specs?: object;
  creative?: {
    id?: string;
    thumbnail_url?: string;
    body?: string;
    url_tags?: string;
    source_instagram_media_id?: string;
    object_story_spec?: SpecCriativo;
    asset_feed_spec?: Record<string, unknown> & { bodies?: Array<{ text?: string }>; link_urls?: Array<{ website_url?: string }> };
  };
}
const CAMPOS_AD = "name,status,effective_status,tracking_specs,creative{id,thumbnail_url,body,url_tags,source_instagram_media_id,object_story_spec,asset_feed_spec}";
const legendaDe = (a: AdModelo): string => {
  const c = a.creative;
  return String(c?.object_story_spec?.link_data?.message ?? c?.object_story_spec?.video_data?.message ?? c?.asset_feed_spec?.bodies?.[0]?.text ?? c?.body ?? "");
};
// Anúncio feito com post do Instagram usa a legenda do post: não tem como trocar sem subir o arquivo.
const legendaEditavel = (a: AdModelo) => {
  const c = a.creative;
  return !c?.source_instagram_media_id && !!(c?.object_story_spec?.link_data || c?.object_story_spec?.video_data || c?.asset_feed_spec?.bodies?.length);
};
type Cta = { type?: string; value?: { lead_gen_form_id?: string; link?: string } };
const ctasDe = (a: AdModelo): Cta[] => {
  const c = a.creative;
  return [c?.object_story_spec?.link_data?.call_to_action, c?.object_story_spec?.video_data?.call_to_action, ...((c?.asset_feed_spec?.call_to_actions as Cta[] | undefined) ?? [])].filter(Boolean) as Cta[];
};
const FORM_LINK = "http://fb.me/"; // link padrão que a própria Meta usa em anúncio de formulário

// Formulários da página. A Meta só lista com o token da própria página.
export async function formularios(cred: MetaCred, pagina: string): Promise<Array<{ id: string; nome: string }>> {
  const p = await ler<{ access_token?: string }>(cred, idMeta(pagina), { fields: "access_token" });
  if (!p.access_token) throw new Error("O token não tem acesso aos formulários desta página.");
  const fs = await listar<{ id: string; name?: string; status?: string }>(montarCred(p.access_token, cred.segredo), `${pagina}/leadgen_forms`, { fields: "id,name,status", limit: 100 }, 300);
  return fs.filter((f) => f.status === "ACTIVE").map((f) => ({ id: f.id, nome: f.name ?? f.id }));
}

function criativoComLegenda(a: AdModelo, texto: string, formulario: string | null): Record<string, string | object> {
  const c = structuredClone(a.creative!);
  const spec = c.object_story_spec;
  for (const d of [spec?.link_data, spec?.video_data]) {
    if (!d) continue;
    d.message = texto;
    // a leitura devolve a imagem pelos dois jeitos; a gravação só aceita um
    if (d.image_hash) {
      delete d.picture;
      delete d.image_url;
    }
  }
  // anúncio de formulário não pode sair sem o formulário: se a leitura não trouxe, usa o escolhido na tela
  if (formulario !== null) {
    const comForm = (cta: Cta | undefined): Cta => {
      if (cta?.value?.lead_gen_form_id) return cta;
      if (!formulario) throw new Error(`Escolha o formulário do anúncio "${a.name}".`);
      return { type: cta?.type ?? "SIGN_UP", value: { ...cta?.value, lead_gen_form_id: formulario } };
    };
    for (const d of [spec?.link_data, spec?.video_data]) if (d) d.call_to_action = comForm(d.call_to_action as Cta | undefined);
    if (c.asset_feed_spec) {
      const afs = c.asset_feed_spec;
      const atuais = (afs.call_to_actions as Cta[] | undefined) ?? [{ type: (afs.call_to_action_types as string[] | undefined)?.[0] }];
      afs.call_to_actions = atuais.map(comForm);
    }
  }
  if (c.asset_feed_spec?.bodies?.length) c.asset_feed_spec.bodies = c.asset_feed_spec.bodies.map((b) => ({ ...b, text: texto }));
  return {
    name: `${a.name} | criativo`,
    ...(spec ? { object_story_spec: spec } : {}),
    ...(c.asset_feed_spec ? { asset_feed_spec: c.asset_feed_spec } : {}),
    ...(c.url_tags ? { url_tags: c.url_tags } : {}),
  };
}

interface ConjuntoModelo {
  name?: string;
  campaign_id?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  start_time?: string;
  end_time?: string;
  optimization_goal?: string;
  destination_type?: string;
  promoted_object?: { page_id?: string; pixel_id?: string; whatsapp_phone_number?: string };
  targeting?: Targeting;
  [k: string]: unknown;
}
// Tudo que define o conjunto. Cria do zero com esses campos em vez do /copies, que a Meta recusa em conjunto de conversas (Etapa 159).
const COPIAR = ["billing_event", "optimization_goal", "bid_strategy", "bid_amount", "bid_constraints", "promoted_object", "destination_type", "is_dynamic_creative", "pacing_type", "adset_schedule", "attribution_spec", "frequency_control_specs", "dsa_beneficiary", "dsa_payor"];
const lerModelo = (cred: MetaCred, id: string, conta: string) =>
  donoDe(cred, id, conta, `campaign_id,daily_budget,lifetime_budget,start_time,end_time,targeting,${COPIAR.join(",")}`) as Promise<ConjuntoModelo>;

function tipoDoModelo(m: ConjuntoModelo): Tipo | null {
  if (/WHATSAPP/.test(m.destination_type ?? "") || m.promoted_object?.whatsapp_phone_number) return "whatsapp";
  if (m.destination_type === "ON_AD" || m.optimization_goal === "LEAD_GENERATION" || m.optimization_goal === "QUALITY_LEAD") return "formulario";
  if (m.destination_type === "INSTAGRAM_PROFILE" || m.optimization_goal === "VISIT_INSTAGRAM_PROFILE") return "visitas_perfil";
  if (m.optimization_goal === "OFFSITE_CONVERSIONS" || m.optimization_goal === "VALUE") return "vendas_site";
  if (m.optimization_goal === "LANDING_PAGE_VIEWS" || m.optimization_goal === "LINK_CLICKS") return "trafego_site";
  if (m.optimization_goal === "REACH") return "alcance";
  return null;
}

type Local = { name?: string; key?: string; radius?: number; distance_unit?: string; latitude?: number; longitude?: number; address_string?: string };
const km = (l: Local) => Math.round(num(l.radius) * (l.distance_unit === "mile" ? 1.609 : 1));

export async function modeloParaTela(cred: MetaCred, conta: string, id: string) {
  const [m, ads, ps] = await Promise.all([lerModelo(cred, id, conta), listar<AdModelo>(cred, `${idMeta(id)}/ads`, { fields: CAMPOS_AD, limit: 50 }, 100), perfis(cred)]);
  return resumirModelo(id, m, ads, ps);
}

// Os conjuntos da conta com tudo que a IA precisa pra montar um anúncio (ativos primeiro).
export async function modelosDaConta(cred: MetaCred, conta: string, maximo: number) {
  type S = ConjuntoModelo & { id: string; effective_status?: string; created_time?: string; campaign?: { id: string; name?: string; daily_budget?: string; lifetime_budget?: string } };
  const [sets, ads, ps] = await Promise.all([
    listar<S>(cred, `act_${conta}/adsets`, { fields: `name,effective_status,created_time,campaign{id,name,daily_budget,lifetime_budget},campaign_id,daily_budget,lifetime_budget,start_time,end_time,targeting,optimization_goal,destination_type,promoted_object`, effective_status: ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED"], limit: 50 }, 100),
    listar<AdModelo & { adset_id?: string }>(cred, `act_${conta}/ads`, { fields: `adset_id,${CAMPOS_AD}`, effective_status: ["ACTIVE", "PAUSED", "ADSET_PAUSED", "CAMPAIGN_PAUSED"], limit: 50 }, 150),
    perfis(cred),
  ]);
  const ativo = (s: S) => s.effective_status === "ACTIVE";
  const escolhidos = sets.sort((a, b) => Number(ativo(b)) - Number(ativo(a)) || (b.created_time ?? "").localeCompare(a.created_time ?? "")).slice(0, maximo);
  return {
    perfis: ps,
    conjuntos: escolhidos.map((s) => ({
      ...resumirModelo(s.id, s, ads.filter((a) => a.adset_id === s.id), ps),
      ativo: ativo(s),
      campanha: { id: s.campaign?.id ?? s.campaign_id ?? "", nome: s.campaign?.name ?? "", cbo: num(s.campaign?.daily_budget) > 0 || num(s.campaign?.lifetime_budget) > 0 },
    })),
  };
}
export type ModeloConta = Awaited<ReturnType<typeof modelosDaConta>>["conjuntos"][number];

function resumirModelo(id: string, m: ConjuntoModelo, ads: AdModelo[], ps: Perfil[]) {
  const geo = (m.targeting?.geo_locations ?? {}) as Record<string, Local[] & string[]>;
  const pontos = (geo.custom_locations ?? []) as Local[];
  const t = m.targeting as (Targeting & { age_min?: number; age_max?: number; genders?: number[] }) | undefined;
  const vivos = ads.filter((a) => !["DELETED", "ARCHIVED"].includes(a.effective_status ?? ""));
  const spec = vivos.map((a) => a.creative?.object_story_spec);
  const cta = (d: Record<string, unknown> | undefined) => (d?.call_to_action as { value?: { link?: string } } | undefined)?.value?.link;
  const link = spec.map((s) => (s?.link_data?.link as string | undefined) ?? cta(s?.video_data)).find(Boolean) ?? vivos.map((a) => a.creative?.asset_feed_spec?.link_urls?.[0]?.website_url).find(Boolean) ?? "";
  return {
    id,
    pagina: m.promoted_object?.page_id ?? null,
    whatsapp: m.promoted_object?.whatsapp_phone_number ?? null,
    pixel: m.promoted_object?.pixel_id ?? null,
    evento: (m.promoted_object as { custom_event_type?: string } | undefined)?.custom_event_type ?? null,
    nome: m.name ?? "",
    nome_sugerido: (m.name ?? "").replace(/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\b/g, diaMes()),
    tipo: tipoDoModelo(m),
    ig_id: ps.find((p) => p.page_id === m.promoted_object?.page_id)?.ig_id ?? null,
    orcamento: (num(m.daily_budget) || num(m.lifetime_budget)) / 100 || null,
    orcamento_tipo: num(m.daily_budget) > 0 ? "diario" : num(m.lifetime_budget) > 0 ? "total" : null,
    idade: [t?.age_min ?? 18, t?.age_max ?? 65] as [number, number],
    genero: t?.genders?.length === 1 ? (t.genders[0] === 2 ? "mulheres" : "homens") : "todos",
    local: [
      ...((geo.cities ?? []) as Local[]).map((c) => `${c.name ?? c.key}${c.radius ? ` +${km(c)} km` : ""}`),
      ...pontos.map((p) => `${p.address_string || p.name || "ponto no mapa"} (raio ${km(p)} km)`),
      ...((geo.regions ?? []) as Local[]).map((c) => c.name ?? c.key ?? ""),
      ...((geo.countries ?? []) as string[]).map((c) => `país inteiro (${c})`),
    ].join("; "),
    ponto: pontos.length === 1 && pontos[0].latitude != null && pontos[0].longitude != null ? { lat: Number(pontos[0].latitude), lng: Number(pontos[0].longitude), raio: Math.max(1, km(pontos[0])) } : null,
    formulario: vivos.flatMap(ctasDe).find((c) => c.value?.lead_gen_form_id)?.value?.lead_gen_form_id ?? null,
    botao: vivos.flatMap(ctasDe)[0]?.type ?? (vivos.map((a) => a.creative?.asset_feed_spec?.call_to_action_types as string[] | undefined).find((x) => x?.length)?.[0] ?? null),
    link: /^https?:\/\/(www\.)?(fb\.me|instagram\.com|api\.whatsapp\.com|wa\.me)/i.test(link) ? "" : link,
    anuncios: vivos.map((a) => ({ id: a.id, nome: a.name ?? a.id, ativo: a.status === "ACTIVE", capa: a.creative?.thumbnail_url ?? null, legenda: legendaDe(a), editavel: legendaEditavel(a) })),
  };
}
export type Modelo = ReturnType<typeof resumirModelo>;

function botaoELink(preset: Preset, a: AnuncioPlano, plano: Plano, p: Perfil) {
  if (preset.destino === "WHATSAPP") {
    const link = "https://api.whatsapp.com/send";
    return { cta: { type: "WHATSAPP_MESSAGE", value: { app_destination: "WHATSAPP", link } }, link };
  }
  if (preset.destino === "INSTAGRAM_PROFILE") {
    const link = `https://www.instagram.com/${p.usuario}/`;
    return { cta: { type: "VIEW_INSTAGRAM_PROFILE", value: { link } }, link };
  }
  if (preset.destino === "ON_AD") {
    if (!plano.formulario) throw new Error("Escolha o formulário.");
    return { cta: { type: a.botao || preset.botao, value: { lead_gen_form_id: idMeta(plano.formulario), link: FORM_LINK } }, link: FORM_LINK };
  }
  const link = a.link || plano.link;
  if (!link || !/^https?:\/\//i.test(link)) throw new Error(`O anúncio "${a.nome}" precisa de um link começando com https://`);
  return { cta: { type: a.botao || preset.botao, value: { link } }, link };
}

// Mensagem que já aparece escrita no WhatsApp quando a pessoa clica (formato do Gerenciador).
const mensagemPronta = (texto: string) =>
  JSON.stringify({
    type: "VISUAL_EDITOR",
    version: 2,
    landing_screen_type: "welcome_message",
    media_type: "text",
    text_format: { customer_action_type: "autofill_message", message: { autofill_message: { content: texto }, text: "Olá! Diga como podemos ajudar você." } },
    user_edit: false,
    surface: "visual_editor_new",
  });

const ehPar = (m: AnuncioPlano["midia"]): m is { feed: Midia; story: Midia } => !!m && typeof m === "object" && "feed" in m;

function validarMidia(m: Midia, nome: string) {
  if (m.tipo === "imagem" ? !m.hash : !m.id) throw new Error(`A mídia do anúncio "${nome}" ainda não foi enviada pra Meta.`);
}

export function montarCriativo(preset: Preset, a: AnuncioPlano, plano: Plano, p: Perfil, postId: string | null): Record<string, string | object> {
  const { cta, link } = botaoELink(preset, a, plano, p);
  if (postId) return { name: `${a.nome} | criativo`, object_id: p.page_id, instagram_user_id: p.ig_id, source_instagram_media_id: postId, call_to_action: cta };
  const boasVindas = preset.destino === "WHATSAPP" && a.mensagem_whatsapp ? mensagemPronta(a.mensagem_whatsapp) : null;
  const historia = { page_id: p.page_id, instagram_user_id: p.ig_id };

  if (ehPar(a.midia)) {
    // Um anúncio com duas mídias: "story" em stories/reels, "feed" no resto.
    const { feed, story } = a.midia;
    if (feed.tipo !== story.tipo) throw new Error(`No anúncio "${a.nome}", feed e story precisam ser do mesmo tipo (2 imagens ou 2 vídeos).`);
    const r = (name: string) => ({ name });
    const midia = (m: Midia, rot: string) => (m.tipo === "imagem" ? { hash: m.hash, adlabels: [r(rot)] } : { video_id: m.id, adlabels: [r(rot)], ...(m.capa ? { thumbnail_url: m.capa } : {}) });
    const img = feed.tipo === "imagem";
    const regra = (rot: "feed" | "story", spec: object, priority: number) => ({
      customization_spec: spec,
      [img ? "image_label" : "video_label"]: r(rot),
      body_label: r(`${rot}_texto`),
      title_label: r(`${rot}_titulo`),
      link_url_label: r(`${rot}_link`),
      priority,
    });
    return {
      name: `${a.nome} | criativo feed+story`,
      object_story_spec: historia,
      asset_feed_spec: {
        [img ? "images" : "videos"]: [midia(feed, "feed"), midia(story, "story")],
        bodies: [{ text: a.texto ?? "", adlabels: [r("feed_texto"), r("story_texto")] }],
        titles: [{ text: a.titulo ?? "", adlabels: [r("feed_titulo"), r("story_titulo")] }],
        link_urls: [{ website_url: link, adlabels: [r("feed_link"), r("story_link")] }],
        call_to_action_types: [cta.type],
        call_to_actions: [cta],
        ad_formats: ["AUTOMATIC_FORMAT"],
        optimization_type: "PLACEMENT",
        asset_customization_rules: [
          regra("story", { publisher_platforms: ["facebook", "instagram", "messenger"], facebook_positions: ["story", "facebook_reels"], instagram_positions: ["story", "reels"], messenger_positions: ["story"] }, 1),
          regra("feed", { age_min: 13, age_max: 65 }, 2),
        ],
        ...(a.descricao ? { descriptions: [{ text: a.descricao }] } : {}),
        ...(boasVindas ? { additional_data: { page_welcome_message: boasVindas } } : {}),
      },
    };
  }

  const m = a.midia as Midia;
  const comum = { message: a.texto ?? "", call_to_action: cta, ...(boasVindas ? { page_welcome_message: boasVindas } : {}) };
  return {
    name: `${a.nome} | criativo`,
    object_story_spec:
      m.tipo === "imagem"
        ? { ...historia, link_data: { ...comum, image_hash: m.hash, link, ...(a.titulo ? { name: a.titulo } : {}), ...(a.descricao ? { description: a.descricao } : {}) } }
        : { ...historia, video_data: { ...comum, video_id: m.id, ...(m.capa ? { image_url: m.capa } : {}), ...(a.titulo ? { title: a.titulo } : {}), ...(a.descricao ? { link_description: a.descricao } : {}) } },
  };
}

const diaMes = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(new Date());
// "suco_natural_feed.png" → "ESTATICO | SUCO NATURAL | 29/12"
export function nomeAutomatico(m: Midia | { feed: Midia; story: Midia }): string {
  const par = ehPar(m);
  const b = par ? m.feed : (m as Midia);
  const tema = (b.arquivo ?? "criativo").replace(/\.[^.]+$/, "").replace(/[_\-\s]+(feed|story|stories|reels?|9x16|4x5|1x1)$/i, "").replace(/[_-]+/g, " ").trim().toUpperCase();
  return `${b.tipo === "video" ? "VIDEO" : "ESTATICO"}${par ? " FEED+STORY" : ""} | ${tema} | ${diaMes()}`;
}

export interface PlanoPronto {
  linhas: string[];
  avisos: string[];
  validar: () => Promise<string[]>;
  aplicar: (criados: Criados) => Promise<void>;
}
export interface Criados {
  campanha: string | null;
  conjuntos: string[];
  anuncios: string[];
}

export async function prepararPlano(cred: MetaCred, conta: string, plano: Plano): Promise<PlanoPronto> {
  const act = `act_${conta}`;
  // cópia sem anúncio novo não usa o tipo (tudo vem do original)
  const soCopia = Array.isArray(plano.conjuntos) && plano.conjuntos.every((s) => s.copiar_de && !s.anuncios?.length);
  const preset = Object.hasOwn(PRESETS, plano.tipo) ? PRESETS[plano.tipo] : soCopia ? PRESETS.alcance : null;
  if (!preset) throw new Error(`Tipo de campanha inválido. Use: ${Object.keys(PRESETS).join(", ")}.`);
  const contaPlano = String(plano.conta ?? "").replace(/^act_/, "");
  if (/^\d+$/.test(contaPlano) && contaPlano !== conta) throw new Error("Esse plano é de outra conta de anúncio.");
  if (!Array.isArray(plano.conjuntos) || !plano.conjuntos.length) throw new Error("O plano precisa de pelo menos um conjunto.");
  // cada anúncio são 2 chamadas na Meta: acima disso estoura o tempo da função e a criação para no meio
  if (plano.conjuntos.reduce((n, s) => n + (s.anuncios?.length ?? 0) + (s.copiar_anuncios?.length ?? 0), 0) > 15) throw new Error("No máximo 15 anúncios por vez.");
  const usuario = String(plano.instagram ?? "").replace(/^@/, "");
  const achado = (await perfis(cred)).find((p) => igual(p.usuario, usuario));
  const perfil = achado as Perfil; // só fica vazio quando é cópia pura (nada novo usa o Instagram)
  if (!achado && plano.conjuntos.some((s) => !s.copiar_de || s.anuncios?.length)) throw new Error(`Instagram @${usuario} não encontrado. Ele e a página precisam estar atribuídos ao usuário do sistema do app da HYPE.`);

  const linhas: string[] = [];
  const avisos: string[] = [];
  const cache = {};

  // ---- campanha: nova, existente, ou a do conjunto existente
  let campanhaId = plano.campanha_id ? idMeta(plano.campanha_id) : null;
  if (!campanhaId && !plano.campanha) {
    const ref = plano.conjuntos[0].conjunto_id ?? plano.conjuntos[0].copiar_de;
    if (!plano.conjuntos.every((s) => s.conjunto_id || s.copiar_de)) throw new Error("Informe a campanha (nova ou existente).");
    campanhaId = idMeta((await ler<{ campaign_id?: string }>(cred, idMeta(ref), { fields: "campaign_id" })).campaign_id);
  }
  let cbo: boolean;
  let vitalicia: boolean;
  let novaCampanha: Record<string, string | number | boolean | object> | null = null;
  let programacao: object | null = null;
  if (campanhaId) {
    const e = await donoDe(cred, campanhaId, conta, "objective,daily_budget,lifetime_budget");
    cbo = num(e.daily_budget) > 0 || num(e.lifetime_budget) > 0;
    vitalicia = num(e.lifetime_budget) > 0;
    const irmaos = await listar<{ adset_schedule?: object[] }>(cred, `${campanhaId}/adsets`, { fields: "adset_schedule", limit: 25 }, 25);
    programacao = irmaos.find((i) => i.adset_schedule?.length)?.adset_schedule ?? null;
    linhas.push(`Campanha existente: ${e.name}`);
  } else {
    const c = plano.campanha!;
    if (!c.nome?.trim()) throw new Error("Dê um nome pra campanha.");
    const [d, t] = [num(c.orcamento_diario), num(c.orcamento_total)];
    cbo = d > 0 || t > 0;
    vitalicia = !(d > 0) && t > 0;
    novaCampanha = {
      name: c.nome.trim(),
      objective: c.objetivo || preset.objetivo,
      status: "PAUSED",
      special_ad_categories: c.categorias_especiais ?? [],
      buying_type: "AUCTION",
      ...(cbo ? { bid_strategy: "LOWEST_COST_WITHOUT_CAP", ...(d > 0 ? { daily_budget: centavos(d) } : { lifetime_budget: centavos(t) }) } : { is_adset_budget_sharing_enabled: false }),
    };
    linhas.push(`Campanha nova: ${c.nome} · ${cbo ? `orçamento da campanha ${reais(d || t)}${d > 0 ? "/dia" : " no total"}` : "orçamento por conjunto"}`);
  }

  // ---- posts do Instagram: link vira ID (procura nos 300 mais recentes)
  let recentes: Awaited<ReturnType<typeof postsInstagram>> | null = null;
  const resolverPost = async (ref: string): Promise<string> => {
    const r = String(ref).trim();
    if (/^\d+$/.test(r)) return r;
    const cod = /\/(?:p|reel|reels|tv)\/([^/?#]+)/.exec(r)?.[1];
    if (!cod) throw new Error(`Não entendi o post "${r}". Use o link do post.`);
    recentes ??= await postsInstagram(cred, perfil.ig_id, 300);
    const a = recentes.find((x) => (x.permalink ?? "").includes(`/${cod}`));
    if (!a) throw new Error(`Post ${r} não está entre os 300 mais recentes de @${perfil.usuario}.`);
    return a.id;
  };

  const modelos = new Map<string, ConjuntoModelo>();
  const montados: Array<{ nome: string; existente: string | null; params: Record<string, string | number | object> | null; ads: Array<{ nome: string; ativo: boolean; criativo: Record<string, string | object> | null; pronto?: string; rastreio?: object }> }> = [];
  for (const s of plano.conjuntos) {
    let params: Record<string, string | number | object> | null = null;
    let nome: string;
    if (s.conjunto_id) {
      const e = await donoDe(cred, s.conjunto_id, conta, "campaign_id");
      if (e.campaign_id !== campanhaId) throw new Error(`O conjunto "${e.name}" é de outra campanha.`);
      nome = e.name ?? s.conjunto_id;
      linhas.push(`Conjunto existente: ${nome}`);
    } else if (s.copiar_de) {
      const m = await lerModelo(cred, s.copiar_de, conta);
      modelos.set(s.copiar_de, m);
      if (m.campaign_id !== campanhaId) throw new Error(`O conjunto "${m.name}" é de outra campanha.`);
      nome = s.nome?.trim() || m.name || "";
      const mudancas: string[] = [];
      const t = limparTargeting(m.targeting ?? {});
      const mp = s.mudar_publico;
      if (mp?.idade || mp?.genero || mp?.local) {
        const novoPub = await montarPublico(cred, conta, { idade: mp.idade, genero: mp.genero, ...mp.local }, cache);
        if (mp.idade) {
          t.age_min = novoPub.targeting.age_min;
          t.age_max = novoPub.targeting.age_max;
          mudancas.push(`${t.age_min} a ${t.age_max} anos`);
        }
        if (mp.genero) {
          delete t.genders;
          if (novoPub.targeting.genders) t.genders = novoPub.targeting.genders;
          mudancas.push(mp.genero);
        }
        if (mp.local) {
          if (!mp.local.cidades?.length && !mp.local.pontos?.length) throw new Error("Escolha a cidade ou o ponto no mapa da nova localização.");
          const antes = t.geo_locations as { location_types?: string[] } | undefined;
          t.geo_locations = { ...(novoPub.targeting.geo_locations as object), ...(antes?.location_types ? { location_types: antes.location_types } : {}) };
          mudancas.push(novoPub.resumo.split(" · ")[0]);
        }
      }
      params = { name: nome, status: "PAUSED", targeting: t };
      for (const k of COPIAR) if (m[k] != null && m[k] !== "") params[k] = m[k] as string | number | object;
      const [d, tot] = [num(s.orcamento_diario), num(s.orcamento_total)];
      if (!cbo) {
        const vitalicio = tot > 0 || (!(d > 0) && num(m.lifetime_budget) > 0);
        const valor = d > 0 ? centavos(d) : tot > 0 ? centavos(tot) : num(m.daily_budget) || num(m.lifetime_budget);
        if (!valor) throw new Error(`Informe o orçamento do conjunto "${nome}".`);
        params[vitalicio ? "lifetime_budget" : "daily_budget"] = valor;
        mudancas.unshift(`${reais(valor / 100)}${vitalicio ? " no total" : "/dia"}`);
      }
      const ini = dataMeta(s.inicio || plano.inicio);
      const fim = dataMeta(s.fim || plano.fim, true) ?? (m.end_time && Date.parse(m.end_time) > Date.now() ? m.end_time : undefined);
      if (ini) params.start_time = ini;
      if (fim) params.end_time = fim;
      if ((params.lifetime_budget || vitalicia) && !fim) throw new Error("O orçamento é total e o conjunto original já terminou: informe a data de fim.");
      linhas.push(`Conjunto novo, igual a "${m.name}": ${nome}`, `   ${mudancas.length ? mudancas.join(" · ") : "sem mudanças"}. O resto do público, posicionamento e destino fica igual.`);
    } else {
      nome = s.nome?.trim() ?? "";
      if (!nome) throw new Error("Dê um nome pro conjunto.");
      const pub = await montarPublico(cred, conta, s.publico, cache);
      avisos.push(...pub.avisos);
      params = { name: nome, status: novaCampanha ? "ACTIVE" : "PAUSED", billing_event: "IMPRESSIONS", optimization_goal: s.otimizacao || preset.otimizacao, targeting: pub.targeting };
      if (preset.destino) params.destination_type = s.destino || preset.destino;
      if (plano.tipo === "whatsapp") {
        const wa = String(plano.whatsapp ?? "").replace(/\D/g, "");
        if (wa.length < 12) throw new Error("Informe o WhatsApp com 55 e DDD (ex.: 5563999999999).");
        params.promoted_object = { page_id: perfil.page_id, whatsapp_phone_number: wa };
      } else if (plano.tipo === "vendas_site") {
        if (!plano.pixel) throw new Error("Escolha o pixel.");
        params.promoted_object = { pixel_id: idMeta(plano.pixel), custom_event_type: plano.evento || "PURCHASE" };
      } else params.promoted_object = { page_id: perfil.page_id };
      const [d, t] = [num(s.orcamento_diario), num(s.orcamento_total)];
      if (cbo) {
        if (d > 0 || t > 0) avisos.push(`A campanha já tem orçamento próprio: o do conjunto "${nome}" foi ignorado.`);
      } else {
        if (!(d > 0) && !(t > 0)) throw new Error(`Informe o orçamento do conjunto "${nome}".`);
        params.bid_strategy = "LOWEST_COST_WITHOUT_CAP";
        if (d > 0) params.daily_budget = centavos(d);
        else params.lifetime_budget = centavos(t);
      }
      const [ini, fim] = [dataMeta(s.inicio || plano.inicio), dataMeta(s.fim || plano.fim, true)];
      if (ini) params.start_time = ini;
      if (fim) params.end_time = fim;
      if ((params.lifetime_budget || vitalicia) && !fim) throw new Error(`O conjunto "${nome}" precisa de data de fim: o orçamento é total.`);
      if (programacao) {
        params.adset_schedule = programacao;
        params.pacing_type = ["day_parting"];
        avisos.push("A programação de horário foi copiada dos outros conjuntos da campanha.");
      }
      linhas.push(`Conjunto novo: ${nome} · ${cbo ? "orçamento da campanha" : `${reais(d || t)}${d > 0 ? "/dia" : " no total"}`}${ini || fim ? ` · ${s.inicio || plano.inicio || "hoje"} a ${s.fim || plano.fim || "sem fim"}` : ""}`, `   ${pub.resumo}`);
    }
    const ads: (typeof montados)[number]["ads"] = [];
    if (s.copiar_de && s.copiar_anuncios?.length) {
      const m = modelos.get(s.copiar_de)!;
      const doModelo = new Map((await listar<AdModelo>(cred, `${idMeta(s.copiar_de)}/ads`, { fields: CAMPOS_AD, limit: 50 }, 100)).map((a) => [a.id, a]));
      for (const c of s.copiar_anuncios) {
        const a = doModelo.get(String(c.id));
        if (!a?.creative?.id) throw new Error("Um dos anúncios escolhidos não está mais no conjunto original.");
        const nova = c.texto !== undefined && c.texto !== legendaDe(a);
        if (nova && !legendaEditavel(a)) throw new Error(`"${a.name}" usa a legenda do post do Instagram e não dá pra trocar.`);
        ads.push({ nome: a.name ?? a.id, ativo: false, criativo: nova ? criativoComLegenda(a, c.texto!, tipoDoModelo(m) === "formulario" ? (plano.formulario ?? "") : null) : null, pronto: a.creative.id, rastreio: a.tracking_specs });
        linhas.push(`   Anúncio copiado: ${a.name}${nova ? " · legenda nova" : ""}`);
      }
    }
    for (const a0 of s.anuncios ?? []) {
      const a = { ...a0 };
      if (typeof a.midia === "string" || (ehPar(a.midia) && typeof a.midia.feed === "string")) throw new Error(`O anúncio "${a.nome ?? ""}" usa um arquivo do seu computador. Anexe o arquivo no formulário ou use um post do Instagram.`);
      if (!a.post && !a.midia) throw new Error(`O anúncio "${a.nome ?? ""}" precisa de um post ou de um arquivo.`);
      a.nome = a.nome?.trim() || (a.midia && !a.post ? nomeAutomatico(a.midia as Midia) : `POST | ${diaMes()}`);
      let post: string | null = null;
      if (a.post) post = await resolverPost(a.post);
      else for (const m of ehPar(a.midia) ? [a.midia.feed, a.midia.story] : [a.midia as Midia]) validarMidia(m, a.nome);
      const ativo = !!s.conjunto_id && !!a.ativo;
      ads.push({ nome: a.nome, ativo, criativo: montarCriativo(preset, a, plano, perfil, post) });
      linhas.push(`   Anúncio: ${a.nome} · ${post ? "post do Instagram" : ehPar(a.midia) ? "feed + story" : (a.midia as Midia).tipo === "video" ? "vídeo" : "imagem"}${ativo ? " · JÁ NASCE ATIVO" : ""}`);
      if (ativo) avisos.push(`"${a.nome}" já começa a rodar assim que for criado.`);
    }
    if ((s.conjunto_id || s.copiar_de) && !ads.length) throw new Error(`Inclua pelo menos um anúncio no conjunto "${nome}".`);
    montados.push({ nome, existente: s.conjunto_id ?? null, params, ads });
  }

  return {
    linhas,
    avisos: [...new Set(avisos)],
    // Pergunta pra Meta se aceita, sem criar nada. Conjunto de campanha nova só dá pra validar depois que ela existe.
    validar: async () => {
      const so = { execution_options: ["validate_only"] };
      const ok: string[] = [];
      if (novaCampanha) {
        await gravar(cred, `${act}/campaigns`, { ...novaCampanha, ...so });
        ok.push("campanha");
      }
      for (const m of montados) {
        if (m.params && !novaCampanha) {
          await gravar(cred, `${act}/adsets`, { ...m.params, campaign_id: campanhaId, ...so });
          ok.push(`conjunto ${m.nome}`);
        }
        for (const a of m.ads) {
          if (!a.criativo) continue; // reaproveita o criativo que já está rodando
          await gravar(cred, `${act}/adcreatives`, { ...a.criativo, ...so });
          ok.push(`criativo ${a.nome}`);
        }
      }
      return ok;
    },
    // `criados` é preenchido passo a passo: se a Meta recusar no meio, quem chamou sabe o que já existe.
    aplicar: async (criados) => {
      criados.campanha = campanhaId;
      if (novaCampanha) criados.campanha = campanhaId = (await gravar<{ id: string }>(cred, `${act}/campaigns`, novaCampanha)).id;
      for (const m of montados) {
        let sid = m.existente;
        if (m.params) {
          sid = (await gravar<{ id: string }>(cred, `${act}/adsets`, { ...m.params, campaign_id: campanhaId })).id;
          criados.conjuntos.push(sid);
        }
        for (const a of m.ads) {
          const creative_id = a.criativo ? (await gravar<{ id: string }>(cred, `${act}/adcreatives`, a.criativo)).id : a.pronto;
          const status = m.existente && !a.ativo ? "PAUSED" : "ACTIVE"; // em conjunto/campanha nova, quem segura é o pai pausado
          criados.anuncios.push((await gravar<{ id: string }>(cred, `${act}/ads`, { name: a.nome, adset_id: sid, creative: { creative_id }, status, tracking_specs: a.rastreio })).id);
        }
      }
    },
  };
}
