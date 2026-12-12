import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { namingAccounts, renameEntity } from "@/lib/naming/scan";
import { metaGetAll } from "@/lib/meta/client";
import { ACTIVE_ISH_STATUSES } from "@/lib/meta/insights";
import { dropPendingFromSnapshot } from "@/lib/offers/page-snapshot";

export const maxDuration = 60;

type RenameItem = { accountId: string; adsetId: string; expectedName: string; name: string };
type RenameResult = { accountId: string; adsetId: string; expectedName: string; ok: boolean; name?: string; error?: string };

const accountKey = (value: string) => value.replace(/^act_/, "");
const ended = (value?: string) => {
  if (!value || value === "0") return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= Date.now();
};

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista pode editar nomes de conjuntos." }, { status: 403 });

    const body = (await request.json()) as { items?: unknown };
    if (!Array.isArray(body.items) || body.items.length === 0) throw new Error("Não há sugestões para aplicar.");
    if (body.items.length > 50) throw new Error("Aplique até 50 sugestões por envio.");

    const items: RenameItem[] = body.items.map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const accountId = String(item.accountId ?? "").replace(/^act_/, "").trim();
      const adsetId = String(item.adsetId ?? "").trim();
      const expectedName = String(item.expectedName ?? "").trim();
      const name = String(item.name ?? "").replace(/\s+/g, " ").trim();
      if (!/^\d+$/.test(accountId) || !/^\d+$/.test(adsetId)) throw new Error("Conta ou conjunto inválido.");
      if (!expectedName) throw new Error("Atualize a leitura antes de aplicar sugestões desatualizadas.");
      if (!name || name.length > 380) throw new Error("Cada nome sugerido precisa ter até 380 caracteres.");
      return { accountId, adsetId, expectedName, name };
    });

    const keys = new Set<string>();
    for (const item of items) {
      const key = `${item.accountId}:${item.adsetId}`;
      if (keys.has(key)) throw new Error("A lista contém conjuntos repetidos. Atualize a leitura e tente novamente.");
      keys.add(key);
    }

    const accounts = await namingAccounts(ctx.db as never, ctx.ownerId);
    const allowed = new Map<string, (typeof accounts)[number]>(
      accounts
        .filter((account) => canSee(ctx, account.ad_account_id))
        .map((account) => [accountKey(account.ad_account_id), account] as const),
    );
    for (const item of items) {
      if (!allowed.has(item.accountId)) return NextResponse.json({ error: "Uma ou mais contas não estão na sua carteira ativa." }, { status: 403 });
    }

    const token = await ctx.token();
    const byAccount = new Map<string, RenameItem[]>();
    for (const item of items) byAccount.set(item.accountId, [...(byAccount.get(item.accountId) ?? []), item]);
    const accountsToProcess = [...byAccount.entries()];
    const results: RenameResult[] = [];
    let cursor = 0;

    // Lê cada conta uma vez e limita a três contas em paralelo para reduzir chamadas repetidas e carga na Meta.
    await Promise.all(Array.from({ length: Math.min(3, accountsToProcess.length) }, async () => {
      while (cursor < accountsToProcess.length) {
        const index = cursor++;
        const [accountId, accountItems] = accountsToProcess[index];
        try {
          const activeAdsets = await metaGetAll<{
            id: string;
            name?: string;
            end_time?: string;
            campaign?: { stop_time?: string };
          }>(token, `/act_${accountId}/adsets`, {
            fields: "id,name,end_time,campaign{stop_time}",
            limit: "500",
            filtering: JSON.stringify([{ field: "adset.effective_status", operator: "IN", value: ACTIVE_ISH_STATUSES }]),
          });
          const byId = new Map(activeAdsets.map((adset) => [adset.id, adset] as const));
          for (const item of accountItems) {
            const adset = byId.get(item.adsetId);
            if (!adset || ended(adset.end_time) || ended(adset.campaign?.stop_time)) {
              results.push({ ...item, ok: false, error: "O conjunto já não está ativo. Atualize a leitura." });
              continue;
            }
            if ((adset.name ?? "") !== item.expectedName) {
              results.push({ ...item, ok: false, error: "O nome mudou desde a leitura. Atualize a leitura antes de aplicar." });
              continue;
            }
            try {
              await renameEntity(token, item.adsetId, item.name);
              results.push({ ...item, ok: true, name: item.name });
            } catch (error) {
              results.push({ ...item, ok: false, error: (error as Error).message.slice(0, 200) });
            }
          }
        } catch (error) {
          const message = (error as Error).message.slice(0, 200);
          results.push(...accountItems.map((item) => ({ ...item, ok: false, error: message })));
        }
      }
    }));

    // Dez/2026: os renomeados saem também da leitura guardada da tela.
    await dropPendingFromSnapshot(ctx.db, ctx.ownerId, results.filter((r) => r.ok));
    return NextResponse.json({ results });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
