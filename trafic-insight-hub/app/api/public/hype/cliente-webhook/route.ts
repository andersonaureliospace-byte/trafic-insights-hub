import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { lerWebhook } from "@/lib/hype/whatsapp";
import { CLIENTE_CAMPOS, processarWebhookCliente, type Cliente } from "@/lib/hype/clientes";

// Etapa 372: webhook da Uazapi do WhatsApp de um CLIENTE (?c=<cliente>&s=<segredo>).
// Lead respondeu → para o follow-up. Cliente escreveu a palavra-chave → avaliação agendada pra 24h depois.
export async function POST(request: Request) {
  const url = new URL(request.url);
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret || url.searchParams.get("s") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const r = lerWebhook(await request.json().catch(() => null));
    if (!r) return NextResponse.json({ ignorado: "sem mensagem" });
    const db = createServiceClient();
    const { data: c } = await db.from("hype_clientes").select(CLIENTE_CAMPOS).eq("id", url.searchParams.get("c") ?? "").maybeSingle();
    if (!c) return NextResponse.json({ ignorado: "cliente não encontrado" });
    return NextResponse.json(await processarWebhookCliente(db, c as Cliente, r));
  } catch (e) {
    return NextResponse.json({ ok: false, erro: (e as Error).message });
  }
}
