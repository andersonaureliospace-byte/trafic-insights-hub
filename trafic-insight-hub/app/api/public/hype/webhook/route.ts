import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { lerWebhook, processarRecebida } from "@/lib/hype/whatsapp";

// Etapa 371: webhook da Uazapi do WhatsApp da PROSPECÇÃO. Protegido pelo segredo no endereço (?s=…).
// Resposta de empresa prospectada → marca "Respondeu", para os follow-ups e (se ligada) a IA tira a dúvida.
export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret || new URL(request.url).searchParams.get("s") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const body = await request.json().catch(() => null);
    const r = lerWebhook(body);
    if (!r) return NextResponse.json({ ignorado: "sem mensagem" });
    const userId = await getMasterId();
    if (!userId) throw new Error("Master não encontrado.");
    return NextResponse.json(await processarRecebida(createServiceClient(), userId, r));
  } catch (e) {
    // 200 pra Uazapi não ficar reenviando; o erro fica no log
    return NextResponse.json({ ok: false, erro: (e as Error).message });
  }
}
