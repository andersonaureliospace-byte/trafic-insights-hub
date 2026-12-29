// Etapa 379: conexão da HYPE com a Meta — app e token PRÓPRIOS (separados da SPEED). Portado do meta.py (meta_anderson).
// Não usa lib/meta/client.ts de propósito: limite de requisições, versão da API e regras da SPEED não se misturam com a HYPE.

import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lerConfig } from "@/lib/hype/whatsapp";

const VERSAO = "v24.0";
const GRAPH = `https://graph.facebook.com/${VERSAO}`;

export interface MetaCred {
  token: string;
  segredo?: string; // chave secreta do app, pra assinar também o token da página
  prova?: string; // appsecret_proof (só quando a chave secreta do app está nas Configurações)
}

export class ErroMeta extends Error {
  readonly codigo: number | null;
  constructor(msg: string, codigo: number | null = null) {
    super(msg);
    this.name = "ErroMeta";
    this.codigo = codigo;
  }
}

export interface MetaConfig {
  app_secret: string;
  pente_fino_ativo: boolean;
  pente_fino_grupo: string;
  pente_fino_pessoal: boolean;
  saldo_minimo: number;
  saldo_dias: number;
  gasto_alerta: number;
  pente_fino_dia: string | null;
  pente_fino_resultado: string | null;
}
export const META_CONFIG_PADRAO: MetaConfig = {
  app_secret: "",
  pente_fino_ativo: true,
  pente_fino_grupo: "120363425267700891@g.us",
  pente_fino_pessoal: true,
  saldo_minimo: 50,
  saldo_dias: 3,
  gasto_alerta: 10,
  pente_fino_dia: null,
  pente_fino_resultado: null,
};

// null = o SQL 0070 ainda não foi rodado (o resto da HYPE segue funcionando).
export async function lerMetaConfig(db: SupabaseClient, userId: string): Promise<MetaConfig | null> {
  const { data, error } = await db.from("hype_meta_config").select(Object.keys(META_CONFIG_PADRAO).join(", ")).eq("user_id", userId).maybeSingle();
  if (error) return null;
  const c = { ...META_CONFIG_PADRAO, ...((data ?? {}) as Partial<MetaConfig>) };
  return { ...c, saldo_minimo: Number(c.saldo_minimo), saldo_dias: Number(c.saldo_dias), gasto_alerta: Number(c.gasto_alerta) };
}

export const montarCred = (token: string, segredo?: string): MetaCred => ({ token, segredo, prova: segredo ? createHmac("sha256", segredo).update(token).digest("hex") : undefined });

// Token da HYPE. Sem ele devolve null — aqui NUNCA cai no token da SPEED (estas telas alteram e criam campanha).
export async function credHypeOuNull(db: SupabaseClient, userId: string): Promise<MetaCred | null> {
  const [cfg, mc] = await Promise.all([lerConfig(db, userId), lerMetaConfig(db, userId)]);
  if (!cfg.meta_token) return null;
  const segredo = mc?.app_secret ?? "";
  return montarCred(cfg.meta_token, segredo);
}

export async function credHype(db: SupabaseClient, userId: string): Promise<MetaCred> {
  const c = await credHypeOuNull(db, userId);
  if (!c) throw new Error("Cole o token da Meta da HYPE em Configurações → Meta Ads da HYPE.");
  return c;
}

type Valor = string | number | boolean | object | null | undefined;
export type Params = Record<string, Valor>;

function preparar(cred: MetaCred, params: Params): URLSearchParams {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined) continue;
    q.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  if (cred.prova) q.set("appsecret_proof", cred.prova);
  return q;
}

const LIMITE = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]);

async function requisitar<T>(cred: MetaCred, metodo: "GET" | "POST", url: string, body?: URLSearchParams): Promise<T> {
  // Só leitura é tentada de novo: repetir um POST que caiu no meio poderia criar a campanha duas vezes.
  const tentativas = metodo === "GET" ? 3 : 1;
  for (let n = 1; ; n++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: metodo,
        headers: { Authorization: `Bearer ${cred.token}` },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      if (n < tentativas) {
        await new Promise((r) => setTimeout(r, 500 * n));
        continue;
      }
      throw new ErroMeta(metodo === "POST" ? "A Meta não respondeu. Confira no Gerenciador se a alteração entrou antes de tentar de novo." : "Sem conexão com a Meta. Tente de novo.");
    }
    const texto = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(texto) as Record<string, unknown>;
    } catch {
      /* resposta que não é JSON */
    }
    if (res.ok && json) return json as T;
    const erro = (json?.error ?? {}) as { code?: number; error_subcode?: number; message?: string; error_user_msg?: string; is_transient?: boolean };
    if (LIMITE.has(erro.code ?? 0)) throw new ErroMeta("A Meta limitou as chamadas do app da HYPE. Aguarde alguns minutos.", erro.code ?? null);
    if ((res.status >= 500 || erro.is_transient) && n < tentativas) {
      await new Promise((r) => setTimeout(r, 500 * n));
      continue;
    }
    if (erro.code === 190) throw new ErroMeta("O token da Meta da HYPE venceu ou é inválido. Troque em Configurações.", 190);
    throw new ErroMeta(`${erro.error_user_msg || erro.message || `HTTP ${res.status}`} [código ${erro.code ?? "-"}/${erro.error_subcode ?? "-"}]`, erro.code ?? null);
  }
}

const limpar = (caminho: string) => caminho.replace(/^\/+/, "");

export function ler<T = Record<string, unknown>>(cred: MetaCred, caminho: string, params: Params = {}): Promise<T> {
  return requisitar<T>(cred, "GET", `${GRAPH}/${limpar(caminho)}?${preparar(cred, params)}`);
}

export function gravar<T = Record<string, unknown>>(cred: MetaCred, caminho: string, params: Params = {}): Promise<T> {
  return requisitar<T>(cred, "POST", `${GRAPH}/${limpar(caminho)}`, preparar(cred, params));
}

// GET que segue a paginação. `maximo` corta a busca (ex.: posts do Instagram).
export async function listar<T = Record<string, unknown>>(cred: MetaCred, caminho: string, params: Params = {}, maximo = 5000): Promise<T[]> {
  type Pagina = { data?: T[]; paging?: { next?: string } };
  let r = await ler<Pagina>(cred, caminho, params);
  const out = [...(r.data ?? [])];
  while (r.paging?.next && out.length < maximo) {
    if (!r.paging.next.startsWith("https://graph.facebook.com/")) break;
    r = await requisitar<Pagina>(cred, "GET", r.paging.next);
    out.push(...(r.data ?? []));
  }
  return out.slice(0, maximo);
}

export function idMeta(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!/^\d{5,25}$/.test(s)) throw new Error("ID da Meta inválido.");
  return s;
}

// Conta precisa estar no painel da HYPE — impede mexer em conta que não é de cliente seu.
export async function exigirConta(db: SupabaseClient, userId: string, conta: unknown) {
  const id = idMeta(String(conta ?? "").replace(/^act_/, ""));
  const { data, error } = await db
    .from("hype_contas_ads")
    .select("id, conta_id, nome, cliente, cpa_meta")
    .eq("user_id", userId)
    .eq("plataforma", "meta")
    .eq("conta_id", id)
    .eq("ativo", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Essa conta não está no painel de Tráfego da HYPE.");
  return data as { id: string; conta_id: string; nome: string; cliente: string; cpa_meta: number | null };
}

export async function registrarAcao(db: SupabaseClient, userId: string, a: { conta_id: string; acao: string; objeto_id?: string; resumo: string; detalhes?: object }) {
  await db.from("hype_meta_acoes").insert({ user_id: userId, conta_id: a.conta_id, acao: a.acao, objeto_id: a.objeto_id ?? "", resumo: a.resumo, detalhes: a.detalhes ?? {} });
}

// Roda em paralelo, no máximo `n` por vez.
export async function emLotes<T, R>(itens: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(itens.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, itens.length) }, async () => {
      while (i < itens.length) {
        const k = i++;
        out[k] = await f(itens[k]);
      }
    }),
  );
  return out;
}

export const infoErro = (e: unknown): number | null => (e instanceof ErroMeta ? e.codigo : null);
