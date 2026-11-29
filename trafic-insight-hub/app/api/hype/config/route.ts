import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { MENSAGEM_PADRAO } from "@/lib/hype/mensagem";

// Etapa 370: configuração da HYPE — link da página de oferta e mensagem de abordagem.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const { data, error } = await db.from("hype_config").select("oferta_url, mensagem_abordagem").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return NextResponse.json({
      oferta_url: data?.oferta_url ?? "",
      mensagem_abordagem: data?.mensagem_abordagem || MENSAGEM_PADRAO,
    });
  } catch (e) {
    return hypeError(e);
  }
}

export async function PUT(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const body = (await request.json()) as { oferta_url?: string; mensagem_abordagem?: string };
    const oferta = String(body.oferta_url ?? "").trim();
    if (oferta && !/^https?:\/\//i.test(oferta)) throw new Error("O link da oferta precisa começar com https://");
    const { error } = await db.from("hype_config").upsert(
      { user_id: userId, oferta_url: oferta, mensagem_abordagem: String(body.mensagem_abordagem ?? "").trim(), updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
