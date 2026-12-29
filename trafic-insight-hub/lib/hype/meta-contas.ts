// Etapa 379: contas da HYPE — painel da aba Tráfego, árvore de campanhas, auditoria e pente fino de uma conta.
// Portado de meta.py (relatorio), auditoria.py, pente_fino.py e metas_neuvira.py.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { lifetimeToDailyEquivalent } from "@/lib/meta/shared";
import { emLotes, ErroMeta, ler, listar, type MetaCred, type MetaConfig } from "@/lib/hype/meta-api";
import { agregar, custo, decidir, dinheiro, inteiro, lerValor, montarMetas, num, resultadosDe, umaCasa, type Decisao, type LinhaInsight, type Metas } from "@/lib/hype/meta-resultados";

export interface ExtraConta {
  conta_id: string;
  resultado: string;
  toleravel: number | null;
  gasto_minimo: number | null;
  limite_custo: number;
  ig_id: string;
  ig_usuario: string;
  destino_relatorio: string;
  destino_nome: string;
}
const EXTRA_CAMPOS = "conta_id, resultado, toleravel, gasto_minimo, limite_custo, ig_id, ig_usuario, destino_relatorio, destino_nome";
export const EXTRA_PADRAO: Omit<ExtraConta, "conta_id"> = { resultado: "", toleravel: null, gasto_minimo: null, limite_custo: 30, ig_id: "", ig_usuario: "", destino_relatorio: "", destino_nome: "" };

export async function lerExtras(db: SupabaseClient, userId: string): Promise<Map<string, ExtraConta>> {
  const { data } = await db.from("hype_meta_contas").select(EXTRA_CAMPOS).eq("user_id", userId);
  return new Map(((data ?? []) as ExtraConta[]).map((e) => [e.conta_id, e]));
}
export async function lerExtra(db: SupabaseClient, userId: string, conta: string): Promise<ExtraConta> {
  return (await lerExtras(db, userId)).get(conta) ?? { conta_id: conta, ...EXTRA_PADRAO };
}

export interface ContaMeta {
  id: string;
  account_id: string;
  name?: string;
  account_status?: number;
  disable_reason?: number;
  currency?: string;
  amount_spent?: string;
  balance?: string;
  spend_cap?: string;
  is_prepay_account?: boolean;
  funding_source_details?: { display_string?: string };
}
const CAMPOS_CONTA = "id,account_id,name,account_status,disable_reason,currency,amount_spent,balance,spend_cap,is_prepay_account,funding_source_details";

export const contasDoToken = (cred: MetaCred) => listar<ContaMeta>(cred, "me/adaccounts", { fields: "id,account_id,name", limit: 100 });
export const infoConta = (cred: MetaCred, conta: string) => ler<ContaMeta>(cred, `act_${conta}`, { fields: CAMPOS_CONTA });

export const STATUS_CONTA: Record<number, string> = {
  1: "Ativa", 2: "Desativada", 3: "Pagamento pendente", 7: "Em análise de risco", 8: "Acerto pendente",
  9: "Em período de carência", 100: "Encerramento pendente", 101: "Encerrada", 201: "Ativa", 202: "Encerrada",
};
const MOTIVO: Record<number, string> = {
  1: "violação de política", 2: "revisão de integridade", 3: "pagamento não concluído", 4: "conta de cartão cancelada",
  5: "revisão de anúncios", 7: "revisão de risco", 8: "conta duplicada", 9: "conta comprometida",
};
export const contaAtiva = (c: ContaMeta) => c.account_status === 1 || c.account_status === 201;
export function situacaoConta(c: ContaMeta): string {
  const s = STATUS_CONTA[c.account_status ?? 0] ?? `Status ${c.account_status}`;
  const m = contaAtiva(c) ? undefined : MOTIVO[c.disable_reason ?? 0];
  return m ? `${s} (${m})` : s;
}

// Saldo real: pré-paga = o "Saldo disponível" que a própria Meta mostra; pós-paga = o que falta pro limite de gastos.
export function saldoConta(c: ContaMeta): { valor: number | null; rotulo: string; acompanha: boolean } {
  if (c.is_prepay_account) {
    const v = lerValor(c.funding_source_details?.display_string);
    return { valor: v, rotulo: v == null ? "saldo não informado" : "saldo", acompanha: v != null };
  }
  const cap = num(c.spend_cap) / 100;
  if (cap > 0) return { valor: cap - num(c.amount_spent) / 100, rotulo: "limite restante", acompanha: true };
  return { valor: num(c.balance) / 100, rotulo: "a pagar", acompanha: false };
}

interface Orcavel {
  daily_budget?: string;
  lifetime_budget?: string;
  start_time?: string;
  stop_time?: string;
  end_time?: string;
  created_time?: string;
}
const passou = (t?: string) => !!t && Date.parse(t) < Date.now();
const futuro = (t?: string) => !!t && Date.parse(t) > Date.now();
const porDia = (o: Orcavel) => (num(o.daily_budget) > 0 ? num(o.daily_budget) / 100 : lifetimeToDailyEquivalent(o.lifetime_budget, o.start_time, o.end_time ?? o.stop_time, o.created_time));

// Orçamento diário do que está rodando de verdade (conjunto ativo, no prazo e com anúncio ativo; CBO conta uma vez).
export async function orcamentoDiario(cred: MetaCred, conta: string): Promise<number> {
  const sets = await listar<Orcavel & { id: string; ads?: { data?: unknown[] }; campaign?: Orcavel & { id: string } }>(cred, `act_${conta}/adsets`, {
    fields: 'daily_budget,lifetime_budget,start_time,end_time,created_time,campaign{id,daily_budget,lifetime_budget,start_time,stop_time,created_time},ads.effective_status(["ACTIVE"]).limit(1){id}',
    effective_status: ["ACTIVE"],
    limit: 200,
  });
  const cbo = new Set<string>();
  let total = 0;
  for (const s of sets) {
    if (!s.ads?.data?.length || passou(s.end_time) || futuro(s.start_time) || passou(s.campaign?.stop_time)) continue;
    const c = s.campaign;
    if (c && (num(c.daily_budget) > 0 || num(c.lifetime_budget) > 0)) {
      if (!cbo.has(c.id)) total += porDia(c);
      cbo.add(c.id);
    } else total += porDia(s);
  }
  return total;
}

const CAMPOS_RESULTADO = "spend,results,objective,actions";
export const insights = (cred: MetaCred, conta: string, nivel: "campaign" | "adset" | "ad", params: Record<string, string | object>, campos = CAMPOS_RESULTADO) =>
  listar<LinhaInsight>(cred, `act_${conta}/insights`, { fields: campos, level: nivel, limit: 500, ...params });

// ------------------------------------------------------------------ árvore: campanha → conjunto → anúncio

export type Nivel = "campaign" | "adset" | "ad";
export interface Item {
  id: string;
  nivel: Nivel;
  pai: string | null;
  nome: string;
  ligado: boolean;
  situacao: string;
  encerrado: boolean;
  orcamento: number | null; // na moeda da conta
  orcamento_tipo: "diario" | "total" | null;
  fim: string | null;
  gasto: number;
  impressoes: number;
  ctr: number;
  cpm: number;
  frequencia: number;
  resultado: { rotulo: string; qtd: number; custo: number | null } | null;
  sem_entrega: boolean;
  decisao: Decisao | null;
  dica: string | null;
  subir_para: string | null; // conjunto VALIDADOS pra onde o anúncio aprovado pode ser copiado
}

const SITUACAO: Record<string, string> = {
  ACTIVE: "Ativo", PAUSED: "Pausado", CAMPAIGN_PAUSED: "Campanha pausada", ADSET_PAUSED: "Conjunto pausado", DISAPPROVED: "Reprovado",
  WITH_ISSUES: "Com problema", IN_PROCESS: "Processando", PENDING_REVIEW: "Em análise", PENDING_BILLING_INFO: "Pagamento pendente",
};

export const PERIODOS: Record<string, { nome: string; dias: number; hoje: boolean }> = {
  hoje: { nome: "Hoje", dias: 1, hoje: true },
  ontem: { nome: "Ontem", dias: 1, hoje: false },
  "3d": { nome: "Últimos 3 dias", dias: 3, hoje: false },
  "7d": { nome: "Últimos 7 dias", dias: 7, hoje: false },
  "30d": { nome: "Últimos 30 dias", dias: 30, hoje: false },
};
export function intervalo(p: string): { since: string; until: string } {
  const { dias, hoje } = PERIODOS[p] ?? PERIODOS["7d"];
  const until = hoje ? todayBrt() : addDaysYmd(todayBrt(), -1);
  return { since: addDaysYmd(until, -(dias - 1)), until };
}

type Entidade = Orcavel & {
  id: string;
  name?: string;
  status?: string;
  effective_status?: string;
  campaign_id?: string;
  adset_id?: string;
  creative?: { source_instagram_media_id?: string; effective_instagram_media_id?: string };
};

export async function arvore(cred: MetaCred, conta: string, periodo: string, pausados: boolean, metas: Metas | null): Promise<{ itens: Item[]; principal: string | null; total: { gasto: number; resultados: ReturnType<typeof agregar> } }> {
  const act = `act_${conta}`;
  const faixa = { time_range: intervalo(periodo) };
  const campos = "spend,impressions,ctr,cpm,frequency,results,objective,actions";
  const [camps, sets, ads, ic, is, ia] = await Promise.all([
    listar<Entidade>(cred, `${act}/campaigns`, { fields: "name,status,effective_status,daily_budget,lifetime_budget,stop_time", effective_status: pausados ? ["ACTIVE", "PAUSED"] : ["ACTIVE"], limit: 200 }),
    listar<Entidade>(cred, `${act}/adsets`, {
      fields: "name,status,effective_status,campaign_id,daily_budget,lifetime_budget,end_time",
      effective_status: pausados ? ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED"] : ["ACTIVE"],
      limit: 200,
    }),
    listar<Entidade>(cred, `${act}/ads`, {
      fields: "name,status,effective_status,campaign_id,adset_id,creative{source_instagram_media_id,effective_instagram_media_id}",
      effective_status: ["ACTIVE", "DISAPPROVED", "WITH_ISSUES", "IN_PROCESS", "PENDING_REVIEW", ...(pausados ? ["PAUSED", "ADSET_PAUSED", "CAMPAIGN_PAUSED"] : [])],
      limit: 200,
    }),
    insights(cred, conta, "campaign", faixa, `campaign_id,${campos}`),
    insights(cred, conta, "adset", faixa, `adset_id,${campos}`),
    insights(cred, conta, "ad", faixa, `ad_id,${campos}`),
  ]);
  const resultados = agregar(ic);
  const principal = metas?.resultado || resultados.find((r) => r.qtd > 0)?.rotulo || resultados[0]?.rotulo || null;

  const item = (e: Entidade, nivel: Nivel, pai: string | null, l: LinhaInsight | undefined): Item => {
    const rs = l ? resultadosDe(l) : [];
    const r = rs.find((x) => x.rotulo === principal && x.qtd > 0) ?? rs.find((x) => x.qtd > 0) ?? rs[0];
    const gasto = num(l?.spend);
    const diario = num(e.daily_budget) / 100;
    const total = num(e.lifetime_budget) / 100;
    return {
      id: e.id,
      nivel,
      pai,
      nome: e.name ?? e.id,
      ligado: e.status === "ACTIVE",
      situacao: SITUACAO[e.effective_status ?? ""] ?? e.effective_status ?? "",
      encerrado: passou(nivel === "campaign" ? e.stop_time : e.end_time),
      orcamento: diario || total || null,
      orcamento_tipo: diario ? "diario" : total ? "total" : null,
      fim: (nivel === "campaign" ? e.stop_time : e.end_time)?.slice(0, 10) ?? null,
      gasto,
      impressoes: num(l?.impressions),
      ctr: num(l?.ctr),
      cpm: num(l?.cpm),
      frequencia: num(l?.frequency),
      resultado: r ? { rotulo: r.rotulo, qtd: r.qtd, custo: custo(gasto, r.qtd) } : null,
      sem_entrega: e.effective_status === "ACTIVE" && gasto === 0,
      decisao: null,
      dica: null,
      subir_para: null,
    };
  };
  const mapa = (ls: LinhaInsight[], k: "campaign_id" | "adset_id" | "ad_id") => new Map(ls.map((l) => [l[k], l]));
  const [mc, ms, ma] = [mapa(ic, "campaign_id"), mapa(is, "adset_id"), mapa(ia, "ad_id")];
  const itensAds = ads.map((a) => item(a, "ad", a.adset_id ?? null, ma.get(a.id)));

  // ---- metas de custo: decide por anúncio; se gastou pouco no período, usa o acumulado dele
  if (metas) {
    const rodando = itensAds.filter((a) => a.situacao === "Ativo");
    const poucos = rodando.filter((a) => a.gasto < metas.gastoMinimo).map((a) => a.id);
    const acumulado = new Map<string | undefined, LinhaInsight>();
    for (let i = 0; i < poucos.length; i += 50) {
      const ls = await insights(cred, conta, "ad", { date_preset: "maximum", filtering: [{ field: "ad.id", operator: "IN", value: poucos.slice(i, i + 50) }] }, `ad_id,${CAMPOS_RESULTADO}`).catch(() => []);
      for (const l of ls) acumulado.set(l.ad_id, l);
    }
    const post = new Map(ads.map((a) => [a.id, a.creative?.source_instagram_media_id || a.creative?.effective_instagram_media_id || a.name || a.id]));
    const setPorId = new Map(sets.map((s) => [s.id, s]));
    for (const a of rodando) {
      const noPeriodo = a.gasto >= metas.gastoMinimo;
      const l = noPeriodo ? ma.get(a.id) : (acumulado.get(a.id) ?? ma.get(a.id));
      const r = l ? resultadosDe(l) : [];
      const alvo = r.find((x) => x.rotulo === principal);
      if (r.length && !alvo) continue; // anúncio de outro objetivo: a meta não vale pra ele
      const gasto = num(l?.spend);
      const qtd = alvo?.qtd ?? 0;
      const c = custo(gasto, qtd);
      const base = noPeriodo ? "" : " (acumulado)";
      a.decisao = decidir(gasto, qtd, metas);
      a.dica =
        a.decisao === "aguardar"
          ? `Faltam ${(metas.gastoMinimo - gasto).toFixed(2).replace(".", ",")} de gasto pra decidir`
          : c === null
            ? `Gastou ${gasto.toFixed(2).replace(".", ",")} sem ${principal ?? "resultado"}${base}`
            : `Custo ${c.toFixed(2).replace(".", ",")}${base}`;
      // Campanha com conjuntos TESTES e VALIDADOS: anúncio aprovado em teste pode subir
      const s = setPorId.get(a.pai ?? "");
      if (a.decisao === "ideal" && s && /TESTE/i.test(s.name ?? "")) {
        const val = sets.find((x) => x.campaign_id === s.campaign_id && x.id !== s.id && /VALIDAD/i.test(x.name ?? ""));
        if (val) {
          const jaTem = ads.some((x) => x.adset_id === val.id && x.status === "ACTIVE" && post.get(x.id) === post.get(a.id));
          if (jaTem) a.dica += " · já está em Validados, pode pausar aqui";
          else {
            a.subir_para = val.id;
            a.dica += " · pronto pra subir pra Validados";
          }
        }
      }
    }
  }

  const itens = [
    ...camps.map((c) => item(c, "campaign", null, mc.get(c.id))),
    ...sets.map((s) => item(s, "adset", s.campaign_id ?? null, ms.get(s.id))),
    ...itensAds,
  ];
  return { itens, principal, total: { gasto: ic.reduce((n, l) => n + num(l.spend), 0), resultados } };
}

// ------------------------------------------------------------------ auditoria

export interface Achado {
  grau: "alta" | "media" | "leve";
  texto: string;
  onde: string;
  conjunto?: string; // id, quando dá pra corrigir com um clique
  correcao?: "expansao_off";
}

interface AdRuim {
  id: string;
  name?: string;
  status?: string;
  effective_status?: string;
  adset?: { status?: string };
  campaign?: { status?: string };
  issues_info?: Array<{ error_summary?: string }>;
}
const RUIM: Record<string, string> = { DISAPPROVED: "reprovado", WITH_ISSUES: "com problema", PENDING_BILLING_INFO: "com pagamento pendente" };
async function anunciosRuins(cred: MetaCred, conta: string): Promise<AdRuim[]> {
  const ads = await listar<AdRuim>(cred, `act_${conta}/ads`, {
    fields: "name,effective_status,status,adset{status},campaign{status},issues_info",
    effective_status: ["DISAPPROVED", "WITH_ISSUES", "PENDING_BILLING_INFO"],
    limit: 100,
  });
  return ads.filter((a) => a.status === "ACTIVE" && a.adset?.status === "ACTIVE" && a.campaign?.status === "ACTIVE");
}

const horaBR = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));

interface GeoLoc {
  countries?: string[];
  cities?: Array<{ radius?: number }>;
  custom_locations?: Array<{ radius?: number }>;
  location_expansion?: { expand_locations?: number };
  [k: string]: unknown;
}

export async function auditar(cred: MetaCred, conta: string, limite: number): Promise<{ conjuntos: number; achados: Achado[] }> {
  const hoje = todayBrt();
  const [info, todos, ruins, imp, sete] = await Promise.all([
    infoConta(cred, conta),
    listar<{ id: string; name?: string; created_time?: string; end_time?: string; campaign?: { name?: string }; ads?: { data?: unknown[] }; targeting?: { geo_locations?: GeoLoc; targeting_automation?: { advantage_audience?: number } } }>(cred, `act_${conta}/adsets`, {
      fields: 'name,targeting,created_time,end_time,campaign{name},ads.effective_status(["ACTIVE"]).limit(1){id}',
      effective_status: ["ACTIVE"],
      limit: 100,
    }),
    anunciosRuins(cred, conta),
    insights(cred, conta, "adset", { date_preset: "today" }, "adset_id,impressions"),
    insights(cred, conta, "adset", { date_preset: "last_7d" }, `adset_id,adset_name,${CAMPOS_RESULTADO}`),
  ]);
  const moeda = info.currency ?? "BRL";
  const achados: Achado[] = [];
  if (!contaAtiva(info)) achados.push({ grau: "alta", onde: "Conta", texto: situacaoConta(info) });
  for (const a of ruins) {
    const motivo = a.issues_info?.[0]?.error_summary;
    achados.push({ grau: "alta", onde: a.name ?? a.id, texto: `Anúncio ${RUIM[a.effective_status ?? ""] ?? a.effective_status}${motivo ? ` (${motivo})` : ""}` });
  }
  const conjuntos = todos.filter((s) => !(s.end_time && s.end_time.slice(0, 10) < hoje)); // a Meta mantém ACTIVE depois do fim
  const comImpressao = new Set(imp.filter((l) => num(l.impressions) > 0).map((l) => l.adset_id));
  const copias = new Set<string>();
  for (const s of conjuntos) {
    const onde = s.name ?? s.id;
    const geo = s.targeting?.geo_locations ?? {};
    if (!["cities", "regions", "custom_locations", "zips", "places", "geo_markets"].some((k) => Array.isArray(geo[k]) && (geo[k] as unknown[]).length))
      achados.push({ grau: "media", onde, texto: `Segmentando ${geo.countries?.join(", ") || "o país"} inteiro, sem cidade ou raio` });
    if (geo.location_expansion?.expand_locations === 1) achados.push({ grau: "media", onde, texto: "Expansão de localização ligada", conjunto: s.id, correcao: "expansao_off" });
    const raios = [...(geo.cities ?? []), ...(geo.custom_locations ?? [])].map((c) => num(c.radius)).filter((r) => r > 0);
    if (s.targeting?.targeting_automation?.advantage_audience === 1 && raios.length && Math.min(...raios) <= 10)
      achados.push({ grau: "leve", onde, texto: `Advantage+ público ligado com raio de ${Math.min(...raios)} km (a Meta pode entregar fora do raio)` });
    if (!s.ads?.data?.length) achados.push({ grau: "media", onde, texto: "Conjunto ativo sem nenhum anúncio ativo" });
    if (horaBR() >= 10 && !comImpressao.has(s.id) && (s.created_time ?? "").slice(0, 10) < hoje) achados.push({ grau: "leve", onde, texto: "Sem impressão hoje" });
    for (const n of [s.campaign?.name ?? "", onde])
      if (/c[oó]pia|\bcopy\b/i.test(n) && !copias.has(n)) {
        copias.add(n);
        achados.push({ grau: "leve", onde: n, texto: "Nome com cara de cópia" });
      }
  }
  const ativos = new Set(conjuntos.map((s) => s.id));
  for (const l of sete) {
    if (!l.adset_id || !ativos.has(l.adset_id)) continue;
    const gasto = num(l.spend);
    for (const r of resultadosDe(l)) {
      const onde = l.adset_name ?? l.adset_id;
      const c = custo(gasto, r.qtd);
      if (c !== null && c > limite) achados.push({ grau: "media", onde, texto: `${r.rotulo} a ${dinheiro(c, moeda)} em 7 dias (limite ${dinheiro(limite, moeda)})` });
      else if (c === null && gasto > limite) achados.push({ grau: "media", onde, texto: `Gastou ${dinheiro(gasto, moeda)} em 7 dias sem ${r.rotulo}` });
    }
  }
  const ordem = { alta: 0, media: 1, leve: 2 };
  return { conjuntos: conjuntos.length, achados: achados.sort((a, b) => ordem[a.grau] - ordem[b.grau]) };
}

// ------------------------------------------------------------------ pente fino diário

export interface PenteFino {
  nome: string;
  linhas: string[];
  alertas: string[];
}

export async function penteFinoConta(cred: MetaCred, conta: { conta_id: string; nome: string; cliente: string; cpa_meta: number | null }, extra: ExtraConta, cfg: MetaConfig): Promise<PenteFino> {
  const id = conta.conta_id;
  const nome = (conta.cliente || conta.nome || id).trim();
  const alertas: string[] = [];
  const linhas: string[] = [];
  const [info, sete, ontem, ruins, conjuntos, entrega] = await Promise.all([
    infoConta(cred, id),
    insights(cred, id, "campaign", { date_preset: "last_7d" }),
    insights(cred, id, "campaign", { date_preset: "yesterday" }),
    anunciosRuins(cred, id),
    listar<{ id: string; name?: string; created_time?: string; end_time?: string }>(cred, `act_${id}/adsets`, { fields: "name,created_time,end_time", effective_status: ["ACTIVE"], limit: 200 }),
    insights(cred, id, "adset", { date_preset: "yesterday" }, "adset_id,impressions"),
  ]);
  const moeda = info.currency ?? "BRL";
  const $ = (v: number) => dinheiro(v, moeda);
  if (!contaAtiva(info)) alertas.push(`conta ${situacaoConta(info).toLowerCase()}`);

  const mediaDia = sete.reduce((n, l) => n + num(l.spend), 0) / 7;
  const s = saldoConta(info);
  if (info.is_prepay_account) {
    if (s.valor === null) linhas.push(`💰 Saldo: ${info.funding_source_details?.display_string || "não informado"}`);
    else {
      const dias = mediaDia > 0 ? s.valor / mediaDia : null;
      const baixo = s.valor < cfg.saldo_minimo || (dias !== null && dias < cfg.saldo_dias);
      linhas.push(`💰 Saldo: ${$(s.valor)}${dias !== null ? ` (~${umaCasa(dias)} dias)` : ""}${baixo ? " ⚠️" : ""}`);
      if (baixo) alertas.push(`saldo baixo: ${$(s.valor)}${dias !== null ? `, dá pra ~${umaCasa(dias)} dias` : ""}`);
    }
  } else {
    linhas.push(`💳 Pós-pago (${info.funding_source_details?.display_string || "forma de pagamento não informada"})${s.acompanha ? ` | limite restante: ${$(s.valor ?? 0)}` : ""}`);
    if (s.acompanha && (s.valor ?? 0) < cfg.saldo_minimo) alertas.push(`limite de gastos quase no fim: ${$(s.valor ?? 0)}`);
  }

  const base = new Map(agregar(sete).map((a) => [a.rotulo, a]));
  const partes: string[] = [];
  for (const a of agregar(ontem)) {
    if (a.gasto === 0 && a.qtd === 0) continue;
    let c = custo(a.gasto, a.qtd);
    if (c !== null && c < 0.01) c = null; // resultado atribuído a gasto de dias anteriores
    partes.push(`${inteiro(a.qtd)} ${a.rotulo}${c ? ` (${$(c)} cada)` : ""}`);
    const b = base.get(a.rotulo);
    if (!a.qtd && a.gasto >= cfg.gasto_alerta) alertas.push(`gastou ${$(a.gasto)} ontem e não teve ${a.rotulo}`);
    else if (c && b?.qtd && a.gasto >= cfg.gasto_alerta) {
      const media = b.gasto / b.qtd;
      if (c > 1.5 * media) alertas.push(`${a.rotulo} saiu ${$(c)} ontem; média dos 7 dias: ${$(media)} (+${Math.round((c / media - 1) * 100)}%)`);
    }
  }
  linhas.push(`📊 Ontem: ${$(ontem.reduce((n, l) => n + num(l.spend), 0))}${partes.length ? ` | ${partes.join(" · ")}` : ""}`);

  if (ruins.length)
    alertas.push(`${ruins.length} anúncio(s) com erro: ${ruins.slice(0, 3).map((a) => `${a.name} (${RUIM[a.effective_status ?? ""] ?? a.effective_status})`).join("; ")}${ruins.length > 3 ? " ..." : ""}`);

  const diaOntem = addDaysYmd(todayBrt(), -1);
  const entregaram = new Set(entrega.filter((l) => num(l.impressions) > 0).map((l) => l.adset_id));
  const parados = conjuntos.filter((c) => !entregaram.has(c.id) && (c.created_time ?? "").slice(0, 10) < diaOntem && !(c.end_time && c.end_time.slice(0, 10) < diaOntem));
  if (parados.length) alertas.push(`${parados.length} conjunto(s) ativo(s) sem entrega ontem: ${parados.slice(0, 3).map((c) => c.name ?? "?").join("; ")}${parados.length > 3 ? " ..." : ""}`);

  // Conta com meta de custo: resumo das decisões dos últimos 3 dias (substitui o metas_neuvira.py)
  const metas = montarMetas(conta.cpa_meta, extra);
  if (metas && mediaDia > 0) {
    const t = await arvore(cred, id, "3d", false, metas).catch(() => null);
    const ads = t?.itens.filter((i) => i.nivel === "ad" && i.decisao) ?? [];
    const n = (f: (i: Item) => boolean) => ads.filter(f).length;
    const caros = n((i) => i.decisao === "caro");
    const subir = n((i) => !!i.subir_para);
    if (ads.length)
      linhas.push(
        `🎯 Meta ${$(metas.ideal)} (3 dias): ${n((i) => i.decisao === "ideal")} no ideal · ${n((i) => i.decisao === "observar")} tolerável · ${caros} caro${caros === 1 ? "" : "s"} · ${n((i) => i.decisao === "aguardar")} em teste${subir ? ` · ${subir} pra subir pra Validados` : ""}`,
      );
    if (caros) alertas.push(`${caros} anúncio(s) acima do tolerável (${$(metas.toleravel)}): ${ads.filter((i) => i.decisao === "caro").slice(0, 3).map((i) => i.nome).join("; ")}`);
  }
  return { nome, linhas, alertas };
}

export function mensagemPenteFino(rs: PenteFino[]): string {
  const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  const hoje = todayBrt();
  const msg = [`*Pente fino HYPE ${dm(hoje)}* (dados de ontem, ${dm(addDaysYmd(hoje, -1))})`, ""];
  const com = rs.filter((r) => r.alertas.length);
  if (com.length) {
    msg.push(`🚨 *Atenção (${com.reduce((n, r) => n + r.alertas.length, 0)})*`);
    for (const r of com) for (const a of r.alertas) msg.push(`• *${r.nome}*: ${a}`);
  } else msg.push("✅ Nenhum problema encontrado.");
  for (const r of rs) if (r.linhas.length) msg.push("", `*${r.nome}*`, ...r.linhas);
  return msg.join("\n");
}

export async function rodarPenteFino(db: SupabaseClient, userId: string, cred: MetaCred, cfg: MetaConfig): Promise<{ texto: string; contas: number }> {
  const [{ data, error }, extras] = await Promise.all([
    db.from("hype_contas_ads").select("conta_id, nome, cliente, cpa_meta").eq("user_id", userId).eq("plataforma", "meta").eq("ativo", true).order("cliente"),
    lerExtras(db, userId),
  ]);
  if (error) throw error;
  const contas = (data ?? []) as Array<{ conta_id: string; nome: string; cliente: string; cpa_meta: number | null }>;
  const rs = await emLotes(contas, 4, (c) =>
    penteFinoConta(cred, c, extras.get(c.conta_id) ?? { conta_id: c.conta_id, ...EXTRA_PADRAO }, cfg).catch(
      (e: Error): PenteFino => ({ nome: (c.cliente || c.nome || c.conta_id).trim(), linhas: [], alertas: [`não consegui ler a conta (${e instanceof ErroMeta ? e.message : "erro inesperado"})`] }),
    ),
  );
  return { texto: mensagemPenteFino(rs), contas: contas.length };
}
