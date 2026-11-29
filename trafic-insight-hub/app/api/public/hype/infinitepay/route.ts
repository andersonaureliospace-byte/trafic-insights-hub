import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { confirmarPagamento } from "@/lib/hype/financeiro";

// Etapa 373: aviso de pagamento da InfinitePay (endereço vai em cada link criado pelo Hub, com ?s=segredo).
// Responde 200 quando processou; 400 faz a InfinitePay tentar de novo.
export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret || new URL(request.url).searchParams.get("s") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const userId = await getMasterId();
    if (!userId) throw new Error("Master não encontrado.");
    return NextResponse.json(await confirmarPagamento(createServiceClient(), userId, body));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
