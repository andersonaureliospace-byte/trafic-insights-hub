import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { createServiceClient } from "@/lib/supabase/server";
import { credsDe, enviarPara, lerConfig, registrar } from "@/lib/hype/whatsapp";

// Etapa 371: conversa de uma empresa prospectada — ler, responder pelo painel e ligar/desligar a IA.
async function dona(userId: string, id: string) {
  const db = createServiceClient();
  const { data } = await db.from("hype_empresas").select("id, user_id, wa, telefone, telefone_intl, status").eq("id", id).maybeSingle();
  if (!data || data.user_id !== userId) throw new Error("Empresa não encontrada.");
  return { db, e: data };
}

export async function GET(request: Request) {
  try {
    const { userId } = await requireMaster();
    const id = new URL(request.url).searchParams.get("empresa_id") ?? "";
    const { db } = await dona(userId, id);
    const { data, error } = await db.from("hype_mensagens").select("id, autor, tipo, texto, created_at").eq("empresa_id", id).order("created_at");
    if (error) throw error;
    return NextResponse.json({ mensagens: data ?? [] });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { userId } = await requireMaster();
    const body = (await request.json()) as { empresa_id?: string; texto?: string };
    const texto = String(body.texto ?? "").trim();
    if (!texto) throw new Error("Escreva a mensagem.");
    const { db, e } = await dona(userId, body.empresa_id ?? "");
    const creds = credsDe(await lerConfig(db, userId));
    if (!creds) throw new Error("Configure o WhatsApp da prospecção em Configurações.");
    await enviarPara(db, creds, e, texto);
    await registrar(db, e.id, "eu", "manual", texto);
    const patch: Record<string, unknown> = { precisa_humano: false, ia_ativa: false };
    if (e.status === "encontrado") Object.assign(patch, { status: "abordado", abordado_em: new Date().toISOString(), na_fila: false });
    await db.from("hype_empresas").update(patch).eq("id", e.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PATCH(request: Request) {
  try {
    const { userId } = await requireMaster();
    const body = (await request.json()) as { empresa_id?: string; ia_ativa?: boolean; precisa_humano?: boolean };
    const { db, e } = await dona(userId, body.empresa_id ?? "");
    const patch: Record<string, unknown> = {};
    if (typeof body.ia_ativa === "boolean") patch.ia_ativa = body.ia_ativa;
    if (typeof body.precisa_humano === "boolean") patch.precisa_humano = body.precisa_humano;
    await db.from("hype_empresas").update(patch).eq("id", e.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
