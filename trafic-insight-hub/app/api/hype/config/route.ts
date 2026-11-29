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

const TEXTOS = ["mensagem_abordagem", "followup_1", "followup_2", "ia_base", "meu_whatsapp", "uazapi_token", "cobranca_msg", "cf_account_id", "cf_api_token", "cf_kv_id", "cf_worker", "whatsapp_hype", "meta_token"] as const;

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
    if (b.infinitepay_handle !== undefined) row.infinitepay_handle = String(b.infinitepay_handle ?? "").trim().replace(/^\$/, "");
    if (b.ativacao_valor !== undefined) row.ativacao_valor = Math.max(1, Number(b.ativacao_valor) || 200);
    if (b.cobranca_dias_antes !== undefined) row.cobranca_dias_antes = Math.min(15, Math.max(0, Math.round(Number(b.cobranca_dias_antes) || 3)));
    if (b.ia_ativa !== undefined) row.ia_ativa = !!b.ia_ativa;
    const { error } = await db.from("hype_config").upsert(row, { onConflict: "user_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
