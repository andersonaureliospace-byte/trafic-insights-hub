// Etapa 372: clientes da HYPE — lead do site cai no CRM do cliente e é chamado na hora pelo WhatsApp DELE;
// follow-up de 15 min (plano Completo); link de avaliação do Google 24h depois da palavra-chave.

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendText, type WhatsappCreds } from "@/lib/whatsapp/client";
import { waDigits } from "@/lib/hype/slug";
import { chave, type lerWebhook } from "@/lib/hype/whatsapp";

export interface Cliente {
  id: string;
  user_id: string;
  empresa_id: string | null;
  nome: string;
  plano: "essencial" | "profissional" | "completo";
  status: "ativacao" | "ativo" | "pausado" | "cancelado";
  dominio: string;
  whatsapp: string;
  place_id: string | null;
  crm_instance_id: string | null;
  uazapi_url: string;
  uazapi_token: string;
  palavra_chave: string;
  msg_boas_vindas: string;
  msg_followup: string;
  msg_avaliacao: string;
  mensalidade: number;
  vencimento_dia: number;
  ativado_em: string | null;
  created_at: string;
  publicado_em: string | null;
  publicacao_erro: string | null;
}

export const CLIENTE_CAMPOS =
  "id, user_id, empresa_id, nome, plano, status, dominio, whatsapp, place_id, crm_instance_id, uazapi_url, uazapi_token, palavra_chave, msg_boas_vindas, msg_followup, msg_avaliacao, mensalidade, vencimento_dia, ativado_em, created_at, publicado_em, publicacao_erro";

export const BOAS_VINDAS_PADRAO = "Olá, {lead}! Aqui é da {empresa}. Recebemos seu pedido pelo site e já vamos te atender. Como podemos ajudar?";
export const FOLLOWUP_CLIENTE_PADRAO = "Oi, {lead}! Conseguiu ver nossa mensagem? Estamos à disposição pra te atender. 😊";
export const AVALIACAO_PADRAO = "Oi, {lead}! Obrigado pela confiança na {empresa}. Se puder, deixe sua avaliação no Google, ajuda muito: {link}";

export const linkAvaliacao = (placeId: string | null) => (placeId ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}` : "");
export const temAutomacao = (c: Pick<Cliente, "plano">) => c.plano !== "essencial";
export const siteNoAr = (c: Pick<Cliente, "status">) => c.status === "ativo" || c.status === "ativacao";

export function credsCliente(c: Pick<Cliente, "uazapi_url" | "uazapi_token">): WhatsappCreds | null {
  return c.uazapi_url && c.uazapi_token ? { api_url: c.uazapi_url, token: c.uazapi_token } : null;
}

const primeiroNome = (n: string) => (n.trim().split(/\s+/)[0] || "").replace(/^./, (x) => x.toUpperCase());
export function preencher(modelo: string, c: Pick<Cliente, "nome" | "place_id">, leadNome: string): string {
  return modelo
    .replaceAll("{lead}", primeiroNome(leadNome) || "tudo bem")
    .replaceAll("{empresa}", c.nome)
    .replaceAll("{link}", linkAvaliacao(c.place_id));
}

async function evento(db: SupabaseClient, leadId: string, note: string, extra: Record<string, unknown> = {}) {
  await db.from("crm_lead_events").insert({ lead_id: leadId, event_type: "note", note, ...extra });
}

// Formulário do site oficial → lead no CRM do cliente → primeira mensagem pelo WhatsApp do cliente.
export async function receberLeadSite(db: SupabaseClient, c: Cliente, lead: { nome: string; telefone: string; mensagem: string }) {
  if (!c.crm_instance_id) throw new Error("Cliente sem CRM.");
  const wa = waDigits(lead.telefone);
  const { data: l, error } = await db
    .from("crm_leads")
    .insert({ crm_instance_id: c.crm_instance_id, name: lead.nome, phone: lead.telefone, wa, mensagem: lead.mensagem || null, status: "novo", source: { origem: "site" } })
    .select("id")
    .single();
  if (error) throw error;
  await db.from("crm_lead_events").insert({ lead_id: l.id, event_type: "created", to_status: "novo", note: lead.mensagem ? `Pelo site: "${lead.mensagem.slice(0, 300)}"` : "Pelo formulário do site." });

  const creds = credsCliente(c);
  if (!temAutomacao(c) || !creds || !wa) return;
  try {
    const texto = preencher(c.msg_boas_vindas || BOAS_VINDAS_PADRAO, c, lead.nome);
    await sendText(creds, wa, texto);
    await db.from("crm_leads").update({ chamado_em: new Date().toISOString(), status: "contato" }).eq("id", l.id);
    await evento(db, l.id, "Chamado no WhatsApp na hora.", { event_type: "status_change", from_status: "novo", to_status: "contato" });
  } catch (err) {
    await evento(db, l.id, `Não consegui chamar no WhatsApp: ${(err as Error).message.slice(0, 200)}`);
  }
}

function horaBrasilia(now = new Date()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }).format(now));
}

// Batida (junto com a da prospecção): follow-up de 15 min e avaliações vencidas. Só das 07h às 22h.
export async function tickClientes(db: SupabaseClient, userId: string): Promise<Record<string, number>> {
  const h = horaBrasilia();
  if (h < 7 || h >= 22) return { followups: 0, avaliacoes: 0 };
  const { data: clientes } = await db.from("hype_clientes").select(CLIENTE_CAMPOS).eq("user_id", userId).in("status", ["ativo", "ativacao"]).neq("plano", "essencial");
  const lista = (clientes ?? []) as Cliente[];
  const porCrm = new Map(lista.filter((c) => c.crm_instance_id).map((c) => [c.crm_instance_id as string, c]));
  if (!porCrm.size) return { followups: 0, avaliacoes: 0 };
  const now = new Date();
  let followups = 0;
  let avaliacoes = 0;

  const completos = lista.filter((c) => c.plano === "completo" && c.crm_instance_id).map((c) => c.crm_instance_id as string);
  if (completos.length) {
    const { data: fu } = await db
      .from("crm_leads")
      .select("id, crm_instance_id, name, wa")
      .in("crm_instance_id", completos)
      .not("chamado_em", "is", null)
      .is("respondeu_em", null)
      .is("followup_em", null)
      .lte("chamado_em", new Date(now.getTime() - 15 * 60_000).toISOString())
      .gte("chamado_em", new Date(now.getTime() - 24 * 3600_000).toISOString())
      .limit(20);
    for (const l of fu ?? []) {
      const c = porCrm.get(l.crm_instance_id as string);
      const creds = c ? credsCliente(c) : null;
      if (!c || !creds || !l.wa) continue;
      await db.from("crm_leads").update({ followup_em: now.toISOString() }).eq("id", l.id); // marca antes: nunca manda 2x
      try {
        await sendText(creds, l.wa as string, preencher(c.msg_followup || FOLLOWUP_CLIENTE_PADRAO, c, l.name as string));
        await evento(db, l.id as string, "Follow-up de 15 min enviado.");
        followups++;
      } catch (err) {
        await evento(db, l.id as string, `Follow-up falhou: ${(err as Error).message.slice(0, 200)}`);
      }
    }
  }

  const { data: av } = await db
    .from("crm_leads")
    .select("id, crm_instance_id, name, wa")
    .in("crm_instance_id", [...porCrm.keys()])
    .is("avaliacao_enviada_em", null)
    .lte("avaliacao_agendada_em", now.toISOString())
    .limit(20);
  for (const l of av ?? []) {
    const c = porCrm.get(l.crm_instance_id as string);
    const creds = c ? credsCliente(c) : null;
    if (!c || !creds || !l.wa || !c.place_id) continue;
    await db.from("crm_leads").update({ avaliacao_enviada_em: now.toISOString() }).eq("id", l.id);
    try {
      await sendText(creds, l.wa as string, preencher(c.msg_avaliacao || AVALIACAO_PADRAO, c, l.name as string));
      await evento(db, l.id as string, "Link de avaliação do Google enviado.");
      avaliacoes++;
    } catch (err) {
      await evento(db, l.id as string, `Link de avaliação falhou: ${(err as Error).message.slice(0, 200)}`);
    }
  }
  return { followups, avaliacoes };
}

const flat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Mensagem no WhatsApp DO CLIENTE (webhook da instância dele).
//  - lead respondeu → para o follow-up
//  - o próprio cliente escreveu a palavra-chave numa conversa → agenda o link de avaliação pra 24h depois
export async function processarWebhookCliente(db: SupabaseClient, c: Cliente, r: NonNullable<ReturnType<typeof lerWebhook>>) {
  if (r.grupo || !c.crm_instance_id) return { ignorado: "grupo ou sem CRM" };
  const numero = r.chatid.split("@")[0];
  const k = chave(numero);
  const { data: leads } = await db
    .from("crm_leads")
    .select("id, wa, phone, status, respondeu_em, avaliacao_agendada_em")
    .eq("crm_instance_id", c.crm_instance_id)
    .order("created_at", { ascending: false })
    .limit(500);
  let lead = (leads ?? []).find((l) => chave(String(l.wa || l.phone || "")) === k);

  if (!r.fromMe) {
    if (lead && !lead.respondeu_em) {
      await db.from("crm_leads").update({ respondeu_em: new Date().toISOString() }).eq("id", lead.id);
      return { ok: true, respondeu: true };
    }
    return { ignorado: "sem lead ou já respondeu" };
  }
  if (r.porApi || !c.palavra_chave.trim() || !flat(r.texto).includes(flat(c.palavra_chave))) return { ignorado: "sem palavra-chave" };

  // Cliente escreveu a palavra-chave pra alguém que não veio do site: cria o lead pra mandar a avaliação mesmo assim.
  if (!lead) {
    const { data: novo } = await db
      .from("crm_leads")
      .insert({ crm_instance_id: c.crm_instance_id, name: "Cliente do WhatsApp", phone: numero, wa: numero, status: "venda", source: { origem: "whatsapp" } })
      .select("id, wa, phone, status, respondeu_em, avaliacao_agendada_em")
      .single();
    lead = novo ?? undefined;
  }
  if (!lead || lead.avaliacao_agendada_em) return { ignorado: "avaliação já agendada" };
  const quando = new Date(Date.now() + 24 * 3600_000).toISOString();
  await db.from("crm_leads").update({ avaliacao_agendada_em: quando, status: "venda", respondeu_em: lead.respondeu_em ?? new Date().toISOString() }).eq("id", lead.id);
  await evento(db, lead.id, `Palavra-chave "${c.palavra_chave}" — link de avaliação agendado pra 24h depois.`, {
    event_type: "status_change",
    from_status: lead.status,
    to_status: "venda",
  });
  return { ok: true, avaliacao: quando };
}
