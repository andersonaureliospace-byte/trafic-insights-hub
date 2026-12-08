import { NextResponse } from "next/server";
import { allowedIds, getHubCtx } from "@/lib/hub-context";
import { gerarFeedbackIA } from "@/lib/feedbacks/gerar";
import { FEEDBACK_BUCKET } from "@/lib/feedbacks/core";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    const body = (await request.json().catch(() => ({}))) as {
      ad_account_id?: unknown;
      pontos?: unknown;
      prints?: unknown;
    };
    const accountId = String(body.ad_account_id ?? "").replace(/^act_/, "").trim();
    if (!/^\d+$/.test(accountId)) throw new Error("Escolha um cliente válido.");
    if (!allowedIds(ctx, [accountId]).includes(accountId)) throw new Error("Essa conta não está disponível para o seu acesso.");

    const { data: binding, error: bindingError } = await ctx.db
      .from("account_bindings")
      .select("ad_account_id")
      .eq("user_id", ctx.ownerId)
      .in("ad_account_id", [accountId, `act_${accountId}`])
      .limit(1)
      .maybeSingle();
    if (bindingError) throw bindingError;
    if (!binding) throw new Error("Cliente não encontrado na carteira.");

    const refs = Array.isArray(body.prints) ? body.prints as Array<{ path?: unknown }> : [];
    const prefix = `${ctx.access.user.id}/prints/`;
    const paths = refs
      .map((p) => String(p?.path ?? ""))
      .filter((path) => path.startsWith(prefix) && !path.includes(".."))
      .slice(0, 3);
    const storage = ctx.db.storage.from(FEEDBACK_BUCKET);
    const printUrls = paths.map((path) => storage.getPublicUrl(path).data.publicUrl);

    const result = await gerarFeedbackIA(ctx.db, ctx.ownerId, {
      adAccountId: accountId,
      dias: 7,
      pontos: String(body.pontos ?? "").trim().slice(0, 1500),
      prints: printUrls,
    });
    return NextResponse.json({ feedback: result.feedback });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
