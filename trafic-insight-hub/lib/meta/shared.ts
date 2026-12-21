// Helpers compartilhados entre insights.ts e breakdown.ts.

// Nome mantido (isVaga) por já estar espalhado pelo código, mas o critério é
// "campanha excluída por nomenclatura" — cobre "vaga"/"seguidores" (já
// existia) e, desde a Etapa 65, também "[TRÁFEGO]" (com ou sem acento), a
// pedido explícito: campanha com essa tag no nome não deve aparecer em
// nenhuma métrica/tela do Painel, igual [VAGA] já não aparecia.
// Dez/2026 (16/12): "tráfego" no NOME não tira mais a campanha do resultado — Tráfego pro WhatsApp (ex.: "PROMO | TRÁFEGO |
// IVS RIO BRANCO 01") conta as conversas; Tráfego pro perfil/site continua fora pelo objetivo + tipo de resultado.
// Dez/2026 (21/12): "vaga" só como PALAVRA (singular). Antes "ULTIMAS VAGAS" (nome de oferta) caía como campanha de
// vaga de emprego e o conjunto sumia das conversas (IVS Blumenau: 90 no Hub × 96 na Meta). Mesmo critério de
// lib/offers/scan.ts e lib/naming/scan.ts (/\bvaga\b/).
export const isVaga = (name?: string) => !!name && /\bvaga\b|seguidores/i.test(name);

// Etapa 84: só "vaga" fica fora do INVESTIMENTO por nome. Seguidores e
// [TRÁFEGO] (que isVaga também pega) contam no investimento — só não entram em
// resultado/CPA (aí continua valendo isVaga, como sempre).
export const isJobCampaign = (name?: string) => !!name && /\bvaga\b/i.test(name);

export const EXCLUDED_OBJECTIVES = new Set([
  "OUTCOME_AWARENESS",
  "BRAND_AWARENESS",
  "REACH",
  "OUTCOME_TRAFFIC",
  "LINK_CLICKS",
  "VIDEO_VIEWS",
  "POST_ENGAGEMENT",
  "PAGE_LIKES",
  "EVENT_RESPONSES",
]);

// Etapa 184: tipos de "resultado" que NÃO são lead/conversa — interação no post, clique, visualização, alcance, curtida. Campanha de
// Engajamento (OUTCOME_ENGAGEMENT) otimizada pra interação no post devolve milhares disso a centavos (ex.: 2.444 em R$ 113 numa campanha
// arquivada de Guaratinguetá) e derrubava o CPA do mês pra R$ 0,76. Esse resultado nunca entra no CPA; o gasto continua no Investimento.
// OUTCOME_ENGAGEMENT com conversas de WhatsApp (messaging_conversation_started) continua contando normalmente.
export const NON_LEAD_RESULT_TYPES = new Set([
  "post_engagement",
  "page_engagement",
  "link_click",
  "landing_page_view",
  "video_view",
  "thruplay",
  "reach",
  "impressions",
  "like",
  "page_like",
]);

export const isNonLeadResultType = (t?: string | null): boolean => !!t && NON_LEAD_RESULT_TYPES.has(t);

// Tipo do resultado de uma linha de insights ("actions:post_engagement" -> "post_engagement"; "reach" -> "reach").
export function resultTypeOf(results: Array<{ indicator?: string }> | undefined): string | null {
  const ind = results?.[0]?.indicator;
  if (!ind) return null;
  return ind.includes(":") ? ind.split(":").slice(1).join(":") : ind;
}

const MESSAGING_ACTIONS = [
  "onsite_conversion.messaging_conversation_started_7d",
  "onsite_conversion.messaging_conversation_started_1d",
  "messaging_conversation_started_7d",
  "messaging_conversation_started_1d",
  "onsite_conversion.messaging_conversation_started",
];
const MESSAGING_ACTION = MESSAGING_ACTIONS[0];

export const isMessagingConversationType = (type?: string | null): boolean =>
  !!type && /messaging.*conversation_started/i.test(type);

// Conversas iniciadas (WhatsApp/Messenger/Direct) dentro de `actions` de uma linha de insights.
export function messagingFromActions(actions: Array<{ action_type?: string; value?: string }> | undefined): number {
  // A Graph API pode devolver nomes diferentes conforme a janela de atribuição. Escolhe uma janela
  // presente em vez de somar 1d + 7d, que contaria as mesmas conversas duas vezes.
  for (const type of MESSAGING_ACTIONS) {
    const value = (actions ?? []).filter((a) => a.action_type === type).reduce((sum, a) => sum + (Number(a.value) || 0), 0);
    if (value > 0) return value;
  }
  // Fallback para nomes de ação novos da família de conversa iniciada, sem somar ações de resposta.
  const extraTypes = [...new Set((actions ?? []).map((a) => a.action_type ?? "").filter((type) => /messaging.*conversation_started/i.test(type)))];
  for (const type of extraTypes) {
    const value = (actions ?? []).filter((a) => a.action_type === type).reduce((sum, a) => sum + (Number(a.value) || 0), 0);
    if (value > 0) return value;
  }
  return 0;
}

// Resultado "de lead" de uma linha de campanha. Caso especial (Guaratinguetá): campanha de Engajamento cujo CONJUNTO otimiza pra conversas
// iniciadas, mas o campo `results` no nível da campanha vem como post_engagement (2.444 em vez das 23 conversas reais no Gerenciador).
// Se o tipo vier como não-lead, usa as conversas iniciadas de `actions` (se houver); sem conversas, continua não-lead e o chamador exclui.
// Etapa 246: lead de formulário (Ijuí, campanha de Leads). Em algumas respostas da Meta o `results` da campanha vem sem
// número pra lead de formulário, mas o lead está em `actions`. Ordem de preferência: um tipo só (não soma, pra não contar
// o mesmo lead duas vezes — "lead_grouped" já inclui o "leadgen").
const LEAD_ACTION_TYPES = ["onsite_conversion.lead_grouped", "leadgen_grouped", "leadgen.other", "lead", "onsite_web_lead"];

export function leadsFromActions(actions: Array<{ action_type?: string; value?: string }> | undefined): number {
  for (const t of LEAD_ACTION_TYPES) {
    const a = (actions ?? []).find((x) => x.action_type === t);
    const n = Number(a?.value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

const isLeadType = (t: string | null) => !!t && /lead/i.test(t);

export function leadResultOf(
  results: Array<{ indicator?: string; values?: Array<{ value?: string }> }> | undefined,
  actions: Array<{ action_type?: string; value?: string }> | undefined,
): { value: number | null; type: string | null } {
  const value = pickFirstNumeric(results);
  const type = resultTypeOf(results);
  if (isNonLeadResultType(type)) {
    const m = messagingFromActions(actions);
    if (m > 0) return { value: m, type: MESSAGING_ACTION };
  }
  // Campanha de lead (ou sem tipo de resultado) sem número em `results`: usa os leads de `actions`.
  if ((value == null || value === 0) && (type == null || isLeadType(type))) {
    const l = leadsFromActions(actions);
    if (l > 0) return { value: l, type: type ?? "lead" };
  }
  // Algumas campanhas de mensagens mostram conversas no Gerenciador, mas a Graph API não preenche `results`
  // no nível do conjunto. Nesses casos o número vem em `actions`, mesmo quando `type` está ausente.
  if (value == null || value === 0) {
    const m = messagingFromActions(actions);
    if (m > 0) return { value: m, type: MESSAGING_ACTION };
  }
  return { value, type };
}

export function pickFirstNumeric(
  arr: Array<{ values?: Array<{ value?: string }> }> | undefined,
): number | null {
  if (!arr) return null;
  for (const item of arr) {
    let sum = 0;
    let found = false;
    for (const v of item?.values ?? []) {
      const n = Number(v?.value);
      if (Number.isFinite(n) && n > 0) {
        sum += n;
        found = true;
      }
    }
    if (found) return sum;
  }
  return null;
}

export function lifetimeToDailyEquivalent(
  lifetimeCents: string | number | undefined | null,
  startTime?: string | null,
  stopTime?: string | null,
  createdTime?: string | null,
): number {
  if (lifetimeCents == null) return 0;
  const lifetime = Number(lifetimeCents) / 100;
  if (!Number.isFinite(lifetime) || lifetime <= 0) return 0;

  const start = startTime || createdTime;
  if (start && stopTime) {
    const s = new Date(start).getTime();
    const e = new Date(stopTime).getTime();
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
      const totalDays = Math.max(1, Math.round((e - s) / 86_400_000));
      return lifetime / totalDays;
    }
  }
  const now = new Date();
  if (stopTime) {
    const stop = new Date(stopTime).getTime();
    const remaining = Math.ceil((stop - now.getTime()) / 86_400_000);
    return lifetime / Math.max(remaining, 1);
  }
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const remaining = daysInMonth - now.getDate() + 1;
  return lifetime / Math.max(remaining, 1);
}

const pageAccessCache = new Map<string, { ok: boolean | null; ts: number }>();
const PAGE_ACCESS_TTL_MS = 10 * 60 * 1000;

export async function checkPageAdsAccess(
  metaGet: <T>(token: string, path: string, params: Record<string, string>) => Promise<T>,
  token: string,
  pageId: string,
): Promise<boolean | null> {
  const cacheKey = `${token.slice(-10)}|${pageId}`;
  const cached = pageAccessCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < PAGE_ACCESS_TTL_MS) return cached.ok;
  try {
    const res = await metaGet<{ id?: string; access_token?: string }>(token, `/${pageId}`, {
      fields: "id,access_token",
    });
    const ok = res.access_token ? true : null;
    pageAccessCache.set(cacheKey, { ok, ts: Date.now() });
    return ok;
  } catch {
    pageAccessCache.set(cacheKey, { ok: null, ts: Date.now() });
    return null;
  }
}

export function extractAdPageId(ad: {
  creative?: {
    object_story_spec?: { page_id?: string };
    effective_object_story_id?: string;
  };
}): string | null {
  const spec = ad.creative?.object_story_spec?.page_id;
  if (spec) return spec;
  const eosi = ad.creative?.effective_object_story_id;
  if (eosi && eosi.includes("_")) return eosi.split("_")[0] || null;
  return null;
}
