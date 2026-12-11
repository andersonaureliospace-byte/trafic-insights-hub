import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { namingAccounts, renameEntity } from "@/lib/naming/scan";
import { metaGetAll } from "@/lib/meta/client";
import { ACTIVE_ISH_STATUSES } from "@/lib/meta/insights";

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista pode editar nomes de conjuntos." }, { status: 403 });

    const body = (await request.json()) as { accountId?: unknown; adsetId?: unknown; name?: unknown };
    const accountId = String(body.accountId ?? "").replace(/^act_/, "").trim();
    const adsetId = String(body.adsetId ?? "").trim();
    const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
    if (!/^\d+$/.test(accountId) || !/^\d+$/.test(adsetId)) throw new Error("Conta ou conjunto inválido.");
    if (!name || name.length > 380) throw new Error("Informe um nome de até 380 caracteres.");

    const accounts = await namingAccounts(ctx.db as never, ctx.ownerId);
    const account = accounts.find((item) => item.ad_account_id.replace(/^act_/, "") === accountId && canSee(ctx, item.ad_account_id));
    if (!account) return NextResponse.json({ error: "Essa conta não está na sua carteira ativa." }, { status: 403 });

    const token = await ctx.token();
    const activeAdsets = await metaGetAll<{ id: string; end_time?: string; campaign?: { stop_time?: string } }>(token, `/act_${accountId}/adsets`, {
      fields: "id,end_time,campaign{stop_time}",
      limit: "500",
      filtering: JSON.stringify([{ field: "adset.effective_status", operator: "IN", value: ACTIVE_ISH_STATUSES }]),
    });
    const adset = activeAdsets.find((item) => item.id === adsetId);
    const ended = (value?: string) => {
      if (!value || value === "0") return false;
      const time = Date.parse(value);
      return Number.isFinite(time) && time <= Date.now();
    };
    if (!adset || ended(adset.end_time) || ended(adset.campaign?.stop_time)) {
      return NextResponse.json({ error: "O conjunto já não está ativo. Atualize a leitura." }, { status: 409 });
    }

    await renameEntity(token, adsetId, name);
    return NextResponse.json({ ok: true, name });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
