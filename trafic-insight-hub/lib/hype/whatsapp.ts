// Etapa 371: WhatsApp da prospecção (Uazapi) — fila de abordagens, follow-ups, respostas e IA de dúvidas.
// Tudo roda no servidor com a chave de serviço (chamado pelo hook do n8n e pelo webhook da Uazapi).

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendText, type WhatsappCreds } from "@/lib/whatsapp/client";
import { llmJson } from "@/lib/ai/llm";
import { waDigits } from "@/lib/hype/slug";
import { COBRANCA_PADRAO, FOLLOWUP_1_PADRAO, FOLLOWUP_2_PADRAO, IA_BASE_PADRAO, MENSAGEM_PADRAO, montarMensagem } from "@/lib/hype/mensagem";

export interface HypeConfig {
  oferta_url: string;
  mensagem_abordagem: string;
  uazapi_url: string;
  uazapi_token: string;
  meu_whatsapp: string;
  limite_diario: number;
  pausado: boolean;
  followup_1: string;
  followup_2: string;
  ia_ativa: boolean;
  ia_base: string;
  proximo_envio_em: string | null;
  infinitepay_handle: string;
  ativacao_valor: number;
  cobranca_dias_antes: number;
  cobranca_msg: string;
  cf_account_id: string;
  cf_api_token: string;
  cf_kv_id: string;
  cf_worker: string;
  whatsapp_hype: string;
  meta_token: string;
}

export const CONFIG_CAMPOS =
  "oferta_url, mensagem_abordagem, uazapi_url, uazapi_token, meu_whatsapp, limite_diario, pausado, followup_1, followup_2, ia_ativa, ia_base, proximo_envio_em, infinitepay_handle, ativacao_valor, cobranca_dias_antes, cobranca_msg, cf_account_id, cf_api_token, cf_kv_id, cf_worker, whatsapp_hype, meta_token";

export async function lerConfig(db: SupabaseClient, userId: string): Promise<HypeConfig> {
  const { data } = await db.from("hype_config").select(CONFIG_CAMPOS).eq("user_id", userId).maybeSingle();
  const c = (data ?? {}) as Partial<HypeConfig>;
  return {
    oferta_url: c.oferta_url ?? "",
    mensagem_abordagem: c.mensagem_abordagem || MENSAGEM_PADRAO,
    uazapi_url: c.uazapi_url ?? "",
    uazapi_token: c.uazapi_token ?? "",
    meu_whatsapp: c.meu_whatsapp ?? "",
    limite_diario: c.limite_diario ?? 30,
    pausado: c.pausado ?? false,
    followup_1: c.followup_1 || FOLLOWUP_1_PADRAO,
    followup_2: c.followup_2 || FOLLOWUP_2_PADRAO,
    ia_ativa: c.ia_ativa ?? true,
    ia_base: c.ia_base || IA_BASE_PADRAO,
    proximo_envio_em: c.proximo_envio_em ?? null,
    infinitepay_handle: (c.infinitepay_handle ?? "").replace(/^\$/, ""),
    ativacao_valor: Number(c.ativacao_valor ?? 200),
    cobranca_dias_antes: c.cobranca_dias_antes ?? 3,
    cobranca_msg: c.cobranca_msg || COBRANCA_PADRAO,
    cf_account_id: c.cf_account_id ?? "",
    cf_api_token: c.cf_api_token ?? "",
    cf_kv_id: c.cf_kv_id ?? "",
    cf_worker: c.cf_worker || "hype-sites",
    whatsapp_hype: c.whatsapp_hype ?? "",
    meta_token: c.meta_token ?? "",
  };
}

export function credsDe(c: HypeConfig): WhatsappCreds | null {
  return c.uazapi_url && c.uazapi_token ? { api_url: c.uazapi_url, token: c.uazapi_token } : null;
}

export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || "https://trafic-insight-hub.vercel.app").replace(/\/+$/, "");
export const linkPrevia = (slug: string) => `${appUrl()}/p/${slug}`;
// Etapa 374: página de oferta — a sua (se configurada) ou a do Hub (/oferta/:slug).
export const linkOferta = (cfg: Pick<HypeConfig, "oferta_url">, slug: string) =>
  cfg.oferta_url ? `${cfg.oferta_url}${cfg.oferta_url.includes("?") ? "&" : "?"}empresa=${encodeURIComponent(slug)}` : `${appUrl()}/oferta/${slug}`;

// Hora de Brasília: só manda abordagem/follow-up de seg a sáb, das 08h às 18h.
export function horarioComercial(now = new Date()): boolean {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "numeric", hour12: false }).formatToParts(now);
  const dia = p.find((x) => x.type === "weekday")?.value ?? "";
  const hora = Number(p.find((x) => x.type === "hour")?.value ?? 0);
  return dia !== "Sun" && hora >= 8 && hora < 18;
}

function inicioDoDiaBrasilia(now = new Date()): string {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now); // AAAA-MM-DD
  return new Date(`${d}T00:00:00-03:00`).toISOString();
}

const DIA = 86_400_000;
const CAMPOS_EMP =
  "id, user_id, nome, nota, total_avaliacoes, cidade, slug, telefone, telefone_intl, wa, status, followups, abordado_em, ultimo_envio_em, respondeu_em, falhas";
type Emp = {
  id: string;
  user_id: string;
  nome: string;
  nota: number | null;
  total_avaliacoes: number;
  cidade: string;
  slug: string;
  telefone: string | null;
  telefone_intl: string | null;
  wa: string | null;
  status: string;
  followups: number;
  abordado_em: string | null;
  ultimo_envio_em: string | null;
  respondeu_em: string | null;
  falhas: number;
};

export async function registrar(db: SupabaseClient, empresaId: string, autor: "lead" | "ia" | "eu" | "sistema", tipo: string, texto: string) {
  await db.from("hype_mensagens").insert({ empresa_id: empresaId, autor, tipo, texto });
}

export async function enviarPara(db: SupabaseClient, creds: WhatsappCreds, e: Pick<Emp, "id" | "wa" | "telefone" | "telefone_intl">, texto: string) {
  const wa = e.wa || waDigits(e.telefone_intl, e.telefone);
  if (!wa) throw new Error("Empresa sem telefone.");
  await sendText(creds, wa, texto);
  if (!e.wa) await db.from("hype_empresas").update({ wa }).eq("id", e.id);
  return wa;
}

// Uma batida do n8n (a cada 2 min): manda no máximo UMA mensagem (follow-up vencido primeiro, depois a fila),
// respeitando pausa, horário comercial, limite do dia e um intervalo aleatório de 4 a 9 min entre envios.
export async function tick(db: SupabaseClient, userId: string): Promise<Record<string, unknown>> {
  const cfg = await lerConfig(db, userId);
  const now = new Date();

  // Etapa 374: 24h depois do follow-up do dia 5 (downsell "vamos apagar em 24h"), sem resposta → Perdido e a prévia sai do ar.
  const { data: velhos } = await db
    .from("hype_empresas")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "abordado")
    .eq("followups", 2)
    .is("respondeu_em", null)
    .lte("ultimo_envio_em", new Date(now.getTime() - DIA).toISOString());
  if (velhos?.length) await db.from("hype_empresas").update({ status: "perdido", na_fila: false, previa_expirada: true }).in("id", velhos.map((v) => v.id));

  if (cfg.pausado) return { ok: true, motivo: "pausado" };
  const creds = credsDe(cfg);
  if (!creds) return { ok: true, motivo: "WhatsApp da prospecção não configurado" };
  if (!horarioComercial(now)) return { ok: true, motivo: "fora do horário (seg a sáb, 08h–18h)" };
  if (cfg.proximo_envio_em && new Date(cfg.proximo_envio_em) > now) return { ok: true, motivo: "aguardando intervalo" };

  const { count } = await db
    .from("hype_mensagens")
    .select("id, hype_empresas!inner(user_id)", { count: "exact", head: true })
    .eq("hype_empresas.user_id", userId)
    .in("tipo", ["abordagem", "followup1", "followup2"])
    .gte("created_at", inicioDoDiaBrasilia(now));
  if ((count ?? 0) >= cfg.limite_diario) return { ok: true, motivo: `limite do dia (${cfg.limite_diario})` };

  // 1) follow-up vencido: dia 2 (followups=0) e dia 5 (followups=1) depois da abordagem, sem resposta
  const base = db
    .from("hype_empresas")
    .select(CAMPOS_EMP)
    .eq("user_id", userId)
    .eq("status", "abordado")
    .eq("nao_perturbe", false)
    .is("respondeu_em", null)
    .lt("falhas", 3);
  const [{ data: fu1 }, { data: fu2 }] = await Promise.all([
    base.eq("followups", 0).lte("abordado_em", new Date(now.getTime() - 2 * DIA).toISOString()).order("abordado_em").limit(1),
    db
      .from("hype_empresas")
      .select(CAMPOS_EMP)
      .eq("user_id", userId)
      .eq("status", "abordado")
      .eq("nao_perturbe", false)
      .is("respondeu_em", null)
      .lt("falhas", 3)
      .eq("followups", 1)
      .lte("abordado_em", new Date(now.getTime() - 5 * DIA).toISOString())
      .order("abordado_em")
      .limit(1),
  ]);

  let alvo: Emp | null = null;
  let tipo = "abordagem";
  let modelo = cfg.mensagem_abordagem;
  if (fu2?.[0]) {
    alvo = fu2[0] as Emp;
    tipo = "followup2";
    modelo = cfg.followup_2;
  } else if (fu1?.[0]) {
    alvo = fu1[0] as Emp;
    tipo = "followup1";
    modelo = cfg.followup_1;
  } else {
    // 2) próxima da fila
    const { data: fila } = await db
      .from("hype_empresas")
      .select(CAMPOS_EMP)
      .eq("user_id", userId)
      .eq("na_fila", true)
      .eq("nao_perturbe", false)
      .lt("falhas", 3)
      .order("enfileirado_em")
      .limit(1);
    alvo = (fila?.[0] as Emp | undefined) ?? null;
  }
  if (!alvo) return { ok: true, motivo: "nada pra enviar" };

  const texto = montarMensagem(modelo, { ...alvo, nota: alvo.nota == null ? null : Number(alvo.nota) }, linkPrevia(alvo.slug), linkOferta(cfg, alvo.slug));
  const proximo = new Date(now.getTime() + (4 + Math.random() * 5) * 60_000).toISOString();
  try {
    const wa = await enviarPara(db, creds, alvo, texto);
    await registrar(db, alvo.id, "eu", tipo, texto);
    const patch: Record<string, unknown> = { ultimo_envio_em: now.toISOString(), falhas: 0, ultimo_erro: null, wa };
    if (tipo === "abordagem") Object.assign(patch, { status: "abordado", abordado_em: now.toISOString(), na_fila: false, followups: 0 });
    else patch.followups = tipo === "followup1" ? 1 : 2;
    await db.from("hype_empresas").update(patch).eq("id", alvo.id);
    await db.from("hype_config").update({ proximo_envio_em: proximo }).eq("user_id", userId);
    return { ok: true, enviado: tipo, empresa: alvo.nome };
  } catch (err) {
    const msg = (err as Error).message;
    await db.from("hype_empresas").update({ falhas: (alvo.falhas ?? 0) + 1, ultimo_erro: msg.slice(0, 300) }).eq("id", alvo.id);
    await db.from("hype_config").update({ proximo_envio_em: proximo }).eq("user_id", userId);
    return { ok: false, erro: msg, empresa: alvo.nome };
  }
}

// ——— Respostas (webhook da Uazapi) ———

interface Recebida {
  chatid: string;
  fromMe: boolean;
  porApi: boolean;
  texto: string;
  grupo: boolean;
}

function textoDe(m: Record<string, unknown>): string {
  if (typeof m.text === "string" && m.text) return m.text;
  const c = m.content as Record<string, unknown> | string | undefined;
  if (typeof c === "string") return c;
  if (c && typeof c === "object") for (const k of ["text", "caption", "conversation"]) if (typeof c[k] === "string" && c[k]) return c[k] as string;
  const t = String(m.messageType ?? "");
  return /audio|ptt/i.test(t) ? "[áudio]" : /image/i.test(t) ? "[imagem]" : t ? `[${t}]` : "";
}

export function lerWebhook(body: unknown): Recebida | null {
  const root = (body ?? {}) as Record<string, unknown>;
  const m = ((root.message ?? (root.data as Record<string, unknown>)?.message ?? root.data ?? root) as Record<string, unknown>) || {};
  const key = (m.key ?? {}) as Record<string, unknown>;
  const chatid = String(m.chatid ?? key.remoteJid ?? m.sender ?? "");
  if (!chatid) return null;
  return {
    chatid,
    fromMe: m.fromMe === true || key.fromMe === true,
    porApi: m.wasSentByApi === true,
    texto: textoDe(m).trim(),
    grupo: chatid.includes("@g.us") || m.isGroup === true,
  };
}

// Mesmo número com ou sem o 9 extra: compara DDD + últimos 8 dígitos.
export const chave = (d: string) => {
  const n = d.replace(/\D/g, "").replace(/^55/, "");
  return n.length >= 10 ? `${n.slice(0, 2)}${n.slice(-8)}` : n;
};

const SAIR = /\b(n[aã]o (quero|tenho interesse|me mande|mande mais)|pare|parar|sair|remover|descadastr|n[aã]o (incomode|perturbe))/i;

export async function processarRecebida(db: SupabaseClient, userId: string, r: Recebida): Promise<Record<string, unknown>> {
  if (r.grupo || !r.texto) return { ignorado: "grupo ou vazio" };
  const alvo = chave(r.chatid.split("@")[0]);
  const { data: cand } = await db
    .from("hype_empresas")
    .select(`${CAMPOS_EMP}, ia_ativa, precisa_humano, nao_perturbe`)
    .eq("user_id", userId)
    .in("status", ["abordado", "respondeu", "negociando", "perdido"]) // Etapa 374: resposta tardia (prévia já apagada) volta pro funil
    .eq("nao_perturbe", false)
    .not("wa", "is", null);
  const e = (cand ?? []).find((x) => chave(String(x.wa)) === alvo) as (Emp & { ia_ativa: boolean; precisa_humano: boolean; nao_perturbe: boolean }) | undefined;
  if (!e) return { ignorado: "não é empresa prospectada" };

  // Mensagem que VOCÊ mandou pelo celular: registra e a IA sai da conversa (você assumiu).
  if (r.fromMe) {
    if (r.porApi) return { ignorado: "enviada pelo Hub" };
    await registrar(db, e.id, "eu", "manual", r.texto);
    await db.from("hype_empresas").update({ ia_ativa: false, precisa_humano: false }).eq("id", e.id);
    return { ok: true, assumiu: true };
  }

  await registrar(db, e.id, "lead", "recebida", r.texto);
  const patch: Record<string, unknown> = { respondeu_em: e.respondeu_em ?? new Date().toISOString(), na_fila: false, previa_expirada: false };
  if (e.status === "abordado" || e.status === "perdido") patch.status = "respondeu";

  if (SAIR.test(r.texto)) {
    Object.assign(patch, { nao_perturbe: true, status: "perdido" });
    await db.from("hype_empresas").update(patch).eq("id", e.id);
    return { ok: true, saiu: true };
  }
  await db.from("hype_empresas").update(patch).eq("id", e.id);

  const cfg = await lerConfig(db, userId);
  const creds = credsDe(cfg);
  if (!creds || !cfg.ia_ativa || !e.ia_ativa || e.precisa_humano) return { ok: true, ia: "desligada" };

  // Histórico curto da conversa pra IA
  const { data: hist } = await db.from("hype_mensagens").select("autor, texto").eq("empresa_id", e.id).order("created_at", { ascending: false }).limit(12);
  const conversa = (hist ?? [])
    .reverse()
    .map((h) => `${h.autor === "lead" ? "Cliente" : "HYPE"}: ${h.texto}`)
    .join("\n");

  try {
    const out = await llmJson<{ resposta?: string; chamar_anderson?: boolean; motivo?: string }>(
      `Você é o assistente da HYPE no WhatsApp. Uma empresa recebeu uma prévia gratuita do próprio site e está respondendo.
Seu papel é SÓ tirar dúvidas simples, com base nas informações abaixo. A venda é feita pelo Anderson.

INFORMAÇÕES:
${cfg.ia_base}
Link da prévia desta empresa: ${linkPrevia(e.slug)}
Página de oferta desta empresa (planos e valores): ${linkOferta(cfg, e.slug)}

REGRAS:
- Respostas curtas (até 3 frases), simpáticas, português do Brasil, sem jargão.
- Se apresente como equipe da HYPE. Se perguntarem se é robô, diga que é um assistente e que o Anderson também acompanha a conversa.
- Nunca invente preço, prazo, desconto ou condição que não esteja nas informações.
- Chame o Anderson (chamar_anderson = true) quando a pessoa quiser fechar, contratar, pedir valores específicos, negociar, reclamar, pedir para falar com uma pessoa, ou perguntar algo que não está nas informações. Nesse caso, a resposta deve só avisar que o Anderson já vai responder.
- Responda SÓ em JSON: {"resposta": "texto", "chamar_anderson": true|false, "motivo": "curto"}`,
      `Conversa até agora:\n${conversa}\n\nÚltima mensagem do cliente: ${r.texto}`,
      { temperature: 0.4, maxTokens: 600 },
    );
    const resposta = String(out.resposta ?? "").trim();
    if (resposta) {
      await enviarPara(db, creds, e, resposta);
      await registrar(db, e.id, "ia", "ia", resposta);
    }
    if (out.chamar_anderson) {
      await db.from("hype_empresas").update({ precisa_humano: true, motivo_humano: String(out.motivo ?? "").slice(0, 200), status: "negociando" }).eq("id", e.id);
      const meu = waDigits(cfg.meu_whatsapp);
      if (meu) {
        await sendText(creds, meu, `🙋 ${e.nome} precisa de você (${out.motivo ?? "quer falar com você"}).\nÚltima mensagem: "${r.texto.slice(0, 200)}"\nNúmero: wa.me/${e.wa}`).catch(() => {});
      }
    }
    return { ok: true, ia: resposta ? "respondeu" : "sem resposta", chamou: !!out.chamar_anderson };
  } catch (err) {
    await db.from("hype_empresas").update({ precisa_humano: true, motivo_humano: `IA falhou: ${(err as Error).message.slice(0, 120)}` }).eq("id", e.id);
    return { ok: false, erro: (err as Error).message };
  }
}
