import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { lerConfig } from "@/lib/hype/whatsapp";

// Etapa 370/371: configuração da HYPE — oferta, mensagens, WhatsApp da prospecção (Uazapi), limite e IA.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const c = await lerConfig(db, userId);
    return NextResponse.json({ ...c, webhook_ok: !!process.env.WHATSAPP_DISPATCH_SECRET });
  } catch (e) {
    return hypeError(e);
  }
}

const TEXTOS = ["mensagem_abordagem", "followup_1", "followup_2", "ia_base", "meu_whatsapp", "uazapi_token"] as const;

export async function PUT(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as Record<string, unknown>;
    const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
    if (b.oferta_url !== undefined) {
      const oferta = String(b.oferta_url ?? "").trim();
      if (oferta && !/^https?:\/\//i.test(oferta)) throw new Error("O link da oferta precisa começar com https://");
      row.oferta_url = oferta;
    }
    if (b.uazapi_url !== undefined) {
      const u = String(b.uazapi_url ?? "").trim().replace(/\/+$/, "");
      if (u && !/^https?:\/\//i.test(u)) throw new Error("O endereço da Uazapi precisa começar com https://");
      row.uazapi_url = u;
    }
    for (const k of TEXTOS) if (b[k] !== undefined) row[k] = String(b[k] ?? "").trim();
    if (b.limite_diario !== undefined) row.limite_diario = Math.min(200, Math.max(1, Math.round(Number(b.limite_diario) || 30)));
    if (b.pausado !== undefined) row.pausado = !!b.pausado;
    if (b.ia_ativa !== undefined) row.ia_ativa = !!b.ia_ativa;
    const { error } = await db.from("hype_config").upsert(row, { onConflict: "user_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
