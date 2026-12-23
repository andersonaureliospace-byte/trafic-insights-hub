import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { conferirAdesao } from "@/lib/estrategia/adesao-server";
import { listOwners } from "@/lib/master";

// Dez/2026: Adesão das ofertas — lê as respostas dos grupos e avisa quem não respondeu. Quem chama é a batida das
// Auditorias (estr-tick, a cada 15 min), uma vez por estrategista: { userId }. Protegido pelo WHATSAPP_DISPATCH_SECRET.
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const { userId } = (await request.json().catch(() => ({}))) as { userId?: string };
    const db = createServiceClient();
    if (!userId || !(await listOwners(db)).includes(userId)) return NextResponse.json({ error: "Estrategista não encontrado." }, { status: 404 });
    const r = await conferirAdesao(db, userId, { avisar: true });
    if (r.erros.length) console.error("adesao-tick", r.erros.join(" | "));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("adesao-tick", (e as Error).message);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
