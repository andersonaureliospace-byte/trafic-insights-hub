import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { gravarGoogle, type GoogleFoto } from "@/lib/hype/trafego";

// Etapa 375: recebe a foto das contas do Google Ads mandada pelo script (de hora em hora). Protegido por ?s=segredo.
export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret || new URL(request.url).searchParams.get("s") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const body = (await request.json().catch(() => ({}))) as { contas?: Array<GoogleFoto & { conta_id?: string }> };
    const userId = await getMasterId();
    if (!userId) throw new Error("Master não encontrado.");
    const gravadas = await gravarGoogle(createServiceClient(), userId, (body.contas ?? []).slice(0, 200));
    return NextResponse.json({ ok: true, gravadas });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
