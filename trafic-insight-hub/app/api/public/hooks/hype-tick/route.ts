import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { tick } from "@/lib/hype/whatsapp";

// Etapa 371: batida da HYPE — o n8n chama a cada 2 min. Manda no máximo uma mensagem por batida
// (follow-up vencido ou a próxima da fila), dentro do horário, do limite do dia e do intervalo aleatório.
export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret || request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const userId = await getMasterId();
    if (!userId) throw new Error("Master não encontrado.");
    return NextResponse.json(await tick(createServiceClient(), userId));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
