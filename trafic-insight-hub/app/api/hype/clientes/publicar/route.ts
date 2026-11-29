import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { lerConfig } from "@/lib/hype/whatsapp";
import { publicarSite } from "@/lib/hype/cloudflare";

// Etapa 373: publica (ou atualiza) o site do cliente no domínio dele, pela Cloudflare.
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const { id } = (await request.json()) as { id?: string };
    const { data: c } = await db.from("hype_clientes").select("id").eq("id", id ?? "").eq("user_id", userId).maybeSingle();
    if (!c) throw new Error("Cliente não encontrado.");
    const r = await publicarSite(db, await lerConfig(db, userId), c.id);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return hypeError(e);
  }
}
