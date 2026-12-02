// Cliente cru da Graph API do Meta. Sem estado — recebe o token em cada chamada.
// Portado do app anterior (src/lib/meta.functions.ts), mesma lógica de retry
// e paginação.

import { invalidateMetaMemo } from "./memo";
import { planoRemanejo } from "./campanhas-remanejadas";

const GRAPH = "https://graph.facebook.com/v21.0";

export type DatePreset =
  | "today"
  | "yesterday"
  | "today_yesterday"
  | "last_3d"
  | "last_3d_plus_today"
  | "last_7d"
  | "this_month"
  | "this_month_until_yesterday"
  | "maximum";

export type DateRangeInput = DatePreset | { since: string; until: string };

export function spDate(d: Date): string {
  // YYYY-MM-DD no fuso America/Sao_Paulo
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function presetParams(preset: DateRangeInput): Record<string, string> {
  if (typeof preset === "object" && preset && "since" in preset) {
    return { time_range: JSON.stringify({ since: preset.since, until: preset.until }) };
  }
  if (preset === "last_3d_plus_today") {
    const now = new Date();
    const until = spDate(now);
    const since = spDate(new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000));
    return { time_range: JSON.stringify({ since, until }) };
  }
  if (preset === "today_yesterday") {
    const now = new Date();
    const until = spDate(now);
    const since = spDate(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    return { time_range: JSON.stringify({ since, until }) };
  }
  if (preset === "this_month_until_yesterday") {
    const now = new Date();
    const todayStr = spDate(now);
    const since = `${todayStr.slice(0, 7)}-01`; // dia 01 do mês atual, fuso de Brasília
    let until = spDate(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    // No dia 1º do mês, "ontem" cai no mês anterior — nesse caso não tem
    // nenhum dia fechado ainda pra mostrar, então usa o próprio dia 1 (until
    // >= since) em vez de mandar um intervalo invertido pra Graph API.
    if (until < since) until = since;
    return { time_range: JSON.stringify({ since, until }) };
  }
  return { date_preset: preset };
}

// Códigos de limite de requisições da Graph API (app/conta/usuário).
function isRateLimitCode(code: unknown): boolean {
  return code === 4 || code === 17 || code === 32 || code === 613 || code === 80004;
}

// Etapa 123: limite do APP inteiro ("Application request limit reached", código 4 / subcódigo 1504022) ou do
// usuário (código 17). Esse limite é por hora e NÃO adianta tentar de novo em segundos — insistir só gasta mais
// chamadas e prolonga o bloqueio. Quando acontece: falha na hora, com mensagem clara, e (por uns minutos,
// nesta instância do servidor) as próximas buscas nem chegam na Meta — "disjuntor".
export class MetaRateLimitError extends Error {
  readonly retryInMs: number;
  constructor(retryInMs: number) {
    super(
      `A Meta limitou as chamadas do app (excesso de requisições). Aguarde uns ${Math.max(1, Math.ceil(retryInMs / 60000))} minutos — libera sozinho. Evite clicar em Atualizar várias vezes.`,
    );
    this.retryInMs = retryInMs;
    this.name = "MetaRateLimitError";
  }
}

const APP_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
let limitedUntil = 0;

function guardAppLimit(): void {
  const left = limitedUntil - Date.now();
  if (left > 0) throw new MetaRateLimitError(left);
}

function isAppLimitText(text: string): boolean {
  try {
    const e = JSON.parse(text)?.error;
    return e?.code === 4 || e?.code === 17 || e?.error_subcode === 1504022;
  } catch {
    return false;
  }
}

function tripAppLimit(): never {
  limitedUntil = Date.now() + APP_LIMIT_COOLDOWN_MS;
  throw new MetaRateLimitError(APP_LIMIT_COOLDOWN_MS);
}

// Pra quem mostra erro na tela: o limite do app está ativo agora (nesta instância)?
export function metaAppLimitedForMs(): number {
  return Math.max(0, limitedUntil - Date.now());
}

// Dez/2026: campanha rodando na conta de outro cliente (lib/meta/campanhas-remanejadas.ts) — tira os números dela da
// conta onde roda e soma na conta do cliente certo. Fora isso, igual à busca crua.
export async function metaGet<T>(
  token: string,
  path: string,
  params: Record<string, string>,
): Promise<T> {
  const plano = planoRemanejo(path, params);
  if (!plano) return metaGetRaw<T>(token, path, params);
  const res = await metaGetRaw<T>(token, path, plano.params);
  if (plano.extras.length === 0) return res;
  const r = res as unknown as { data?: unknown[]; paging?: unknown };
  if (!Array.isArray(r?.data)) return res;
  const extra: unknown[] = [];
  for (const x of plano.extras) extra.push(...(await metaGetAllRaw<unknown>(token, x.path, x.params)));
  return { ...r, data: [...r.data, ...extra] } as unknown as T;
}

export async function metaGetAll<T>(
  token: string,
  path: string,
  params: Record<string, string>,
  maxPages = 5,
): Promise<T[]> {
  const plano = planoRemanejo(path, params);
  if (!plano) return metaGetAllRaw<T>(token, path, params, maxPages);
  const out = await metaGetAllRaw<T>(token, path, plano.params, maxPages);
  for (const x of plano.extras) out.push(...(await metaGetAllRaw<T>(token, x.path, x.params, maxPages)));
  return out;
}

async function metaGetRaw<T>(
  token: string,
  path: string,
  params: Record<string, string>,
): Promise<T> {
  const qs = new URLSearchParams({ ...params, access_token: token });
  const url = `${GRAPH}${path}?${qs.toString()}`;
  const maxAttempts = 3;
  let lastErr: unknown = null;
  guardAppLimit();
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return (await res.json()) as T;
      const text = await res.text();
      if (isAppLimitText(text)) tripAppLimit();
      let transient = res.status >= 500 || res.status === 429;
      let limited = false;
      if (!transient) {
        try {
          const j = JSON.parse(text);
          if (j?.error?.is_transient) transient = true;
          // Etapa 118: limite de requisições da Meta volta como HTTP 400 (códigos 4, 17, 32, 613,
          // 80004) — antes não era tentado de novo e a conta ficava com erro na hora.
          if (isRateLimitCode(j?.error?.code)) {
            transient = true;
            limited = true;
          }
        } catch {
          /* not json */
        }
      }
      if (transient && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, (limited ? 2500 : 400) * attempt));
        continue;
      }
      throw new Error(`Meta API ${res.status}: ${text}`);
    } catch (e) {
      lastErr = e;
      if (e instanceof MetaRateLimitError) throw e; // limite do app: não insiste
      if (attempt >= maxAttempts) throw e;
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Meta API: falha desconhecida");
}

async function metaGetAllRaw<T>(
  token: string,
  path: string,
  params: Record<string, string>,
  maxPages = 5,
): Promise<T[]> {
  const out: T[] = [];
  const qs = new URLSearchParams({ ...params, access_token: token });
  let url = `${GRAPH}${path}?${qs.toString()}`;
  for (let i = 0; i < maxPages; i++) {
    guardAppLimit();
    let res = await fetch(url);
    // Etapa 118: até 2 novas tentativas (com espera) em 5xx/429 ou limite de requisições.
    for (let attempt = 1; !res.ok && attempt <= 2; attempt++) {
      const text = await res.clone().text();
      if (isAppLimitText(text)) tripAppLimit();
      let retry = res.status >= 500 || res.status === 429;
      let limited = false;
      try {
        const j = JSON.parse(text);
        if (j?.error?.is_transient) retry = true;
        if (isRateLimitCode(j?.error?.code)) {
          retry = true;
          limited = true;
        }
      } catch {
        /* não é JSON */
      }
      if (!retry) break;
      await new Promise((r) => setTimeout(r, (limited ? 2500 : 400) * attempt));
      res = await fetch(url);
    }
    if (!res.ok) {
      const text = await res.text();
      if (isAppLimitText(text)) tripAppLimit();
      throw new Error(`Meta API ${res.status}: ${text}`);
    }
    const json = (await res.json()) as { data?: T[]; paging?: { next?: string } };
    if (json.data) out.push(...json.data);
    if (!json.paging?.next) break;
    url = json.paging.next;
  }
  return out;
}

// Códigos clássicos de rate limit da Graph API (nível de app/conta/usuário) —
// "There have been too many calls..." e primos. Tratado à parte do
// transient/5xx comum porque pede um backoff bem mais longo pra ter chance
// de resolver (usado pelas ações em massa da Análise, Etapa 33).
function classifyPostError(status: number, text: string): { transient: boolean; rateLimited: boolean; msg: string } {
  let msg = text;
  let transient = status >= 500 || status === 429;
  let rateLimited = false;
  try {
    const j = JSON.parse(text);
    msg = j?.error?.error_user_msg || j?.error?.message || text;
    const code = j?.error?.code;
    if (j?.error?.is_transient) transient = true;
    if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80004) {
      rateLimited = true;
      transient = true;
    }
  } catch {
    // não é JSON, segue com o texto cru
  }
  return { transient, rateLimited, msg };
}

export async function metaPost<T>(
  token: string,
  path: string,
  params: Record<string, string>,
): Promise<T> {
  const body = new URLSearchParams({ ...params, access_token: token });
  const maxAttempts = 4;
  let lastMsg = "Meta API: falha desconhecida ao tentar de novo";
  let lastStatus = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(`${GRAPH}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (res.ok) {
      invalidateMetaMemo(); // Etapa 124: depois de qualquer escrita, as respostas guardadas deixam de valer
      return res.json() as Promise<T>;
    }
    const text = await res.text();
    const { transient, rateLimited, msg } = classifyPostError(res.status, text);
    lastMsg = msg;
    lastStatus = res.status;
    if (transient && attempt < maxAttempts) {
      // Rate limit real da Meta pede mais tempo pra esvaziar o balde do que
      // um 5xx comum — por isso o backoff é bem maior nesse caso.
      const delay = rateLimited ? 3000 * attempt : 500 * attempt;
      await new Promise((r) => setTimeout(r, delay));
      continue;
    }
    throw new Error(`Meta API ${res.status}: ${msg}`);
  }
  throw new Error(`Meta API ${lastStatus}: ${lastMsg}`);
}
