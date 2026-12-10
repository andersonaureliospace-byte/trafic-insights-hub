import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";

export async function GET() {
  try {
    // Etapa 354: gestor vê a configuração de saldo só das contas dele (da carteira do estrategista)
    const ctx = await getHubCtx();
    const { data, error } = await ctx.db.from("pix_accounts").select("*").eq("user_id", ctx.ownerId);
    if (error) throw error;
    return NextResponse.json({ pixAccounts: (data ?? []).filter((r) => canSee(ctx, r.ad_account_id as string)) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    // Etapa 354: gestor configura o saldo só das contas dele (grava na carteira do estrategista)
    const ctx = await getHubCtx();
    const supabase = ctx.db;
    const body = await request.json();
    if (ctx.isGestor && ("payment_type" in body || "alert_threshold" in body)) {
      return NextResponse.json({ error: "Tipo de pagamento e limite da ficha só podem ser alterados pelo estrategista." }, { status: 403 });
    }
    const ad_account_id = String(body.ad_account_id ?? "").trim();
    if (!ad_account_id) throw new Error("ad_account_id é obrigatório.");
    if (!canSee(ctx, ad_account_id)) return NextResponse.json({ error: "Sem permissão pra essa conta." }, { status: 403 });

    const patch: Record<string, unknown> = { user_id: ctx.ownerId, ad_account_id, updated_at: new Date().toISOString() };
    const WHITELIST = [
      "payment_type",
      "base_amount",
      "notes",
      "alert_threshold",
      "friday_multiplier",
      // Etapa 73: destino do envio de PIX por WhatsApp — configurado uma vez
      // aqui (raramente muda), ver supabase/migrations/0022_*.
      "pix_target_type",
      "pix_target_number",
      // Etapa 81: "Saldo por fundos" — independente do Tipo de conta (ver
      // supabase/migrations/0025_*). funds_balance_watermark só é escrito
      // pelo próprio app (nunca editado manualmente), sempre junto de
      // funds_balance_amount, pra resetar o ponto de partida do cálculo.
      "funds_balance_enabled",
      "funds_balance_amount",
      "funds_balance_currency",
      "funds_balance_watermark",
    ];
    for (const key of WHITELIST) {
      if (key in body) patch[key] = body[key];
    }

    const { error } = await supabase.from("pix_accounts").upsert(patch, { onConflict: "user_id,ad_account_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
