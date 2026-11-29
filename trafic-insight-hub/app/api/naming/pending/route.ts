import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { isPeakNow } from "@/lib/naming/pending";
import { renameEntity } from "@/lib/naming/scan";
import { hasCopy } from "@/lib/naming/rules";

// Etapa 353: popup da auditoria de nomenclatura dos NOVOS — só para o GESTOR, só as contas em que ele é o Responsável.
//   GET  → pendências + se agora é horário de pico (aí pode "Ajustar depois")
//   POST { ids } → aplica a sugestão (renomeia na Meta) de cada pendência; "Aprovar todas" manda todos os ids.
export const maxDuration = 60;

type Row = {
  id: string;
  entity: "campaign" | "adset" | "ad";
  entity_id: string;
  ad_account_id: string;
  client_name: string | null;
  current_name: string;
  suggestion: string | null;
  problems: string[] | null;
  needs_input: boolean;
  entity_created_at: string | null;
};

const COLS = "id, entity, entity_id, ad_account_id, client_name, current_name, suggestion, problems, needs_input, entity_created_at";

export async function GET() {
  try {
    const ctx = await getHubCtx();
    if (!ctx.isGestor) return NextResponse.json({ items: [], peak: isPeakNow() });
    const { data, error } = await ctx.db
      .from("naming_pending")
      .select(COLS)
      .eq("user_id", ctx.ownerId)
      .eq("status", "pendente")
      .order("entity_created_at", { ascending: true });
    if (error) {
      // migration ainda não rodada: sem popup
      console.error("naming_pending indisponível:", error.message);
      return NextResponse.json({ items: [], peak: isPeakNow() });
    }
    const items = ((data ?? []) as Row[]).filter((r) => canSee(ctx, r.ad_account_id));
    return NextResponse.json({ items, peak: isPeakNow() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (!ctx.isGestor) return NextResponse.json({ error: "Só o gestor responsável aprova por aqui." }, { status: 403 });
    const body = (await request.json()) as { ids?: unknown };
    const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === "string").slice(0, 100);
    if (ids.length === 0) return NextResponse.json({ error: "Nada selecionado." }, { status: 400 });

    const { data, error } = await ctx.db.from("naming_pending").select(COLS).eq("user_id", ctx.ownerId).eq("status", "pendente").in("id", ids);
    if (error) throw new Error(error.message);
    const rows = ((data ?? []) as Row[]).filter((r) => canSee(ctx, r.ad_account_id));

    const token = await ctx.token();
    const who = ctx.access.gestorName ?? ctx.access.email;
    const deadline = Date.now() + 50_000;
    const results: Array<{ id: string; ok: boolean; error?: string }> = [];
    for (const r of rows) {
      const name = r.suggestion?.replace(/\s+/g, " ").trim();
      if (!name || r.needs_input || hasCopy(name)) {
        results.push({ id: r.id, ok: false, error: "Sem sugestão completa — ajuste no Gerenciador." });
        continue;
      }
      if (Date.now() > deadline) {
        results.push({ id: r.id, ok: false, error: "Tempo esgotado — tente de novo." });
        continue;
      }
      try {
        await renameEntity(token, r.entity_id, name);
        const now = new Date().toISOString();
        await ctx.db
          .from("naming_pending")
          .update({ status: "ajustado", current_name: name, error: null, resolved_by: who, resolved_at: now, updated_at: now })
          .eq("id", r.id);
        results.push({ id: r.id, ok: true });
      } catch (e) {
        const msg = (e as Error).message.slice(0, 300);
        await ctx.db.from("naming_pending").update({ error: msg, updated_at: new Date().toISOString() }).eq("id", r.id);
        results.push({ id: r.id, ok: false, error: msg });
      }
      await new Promise((res) => setTimeout(res, 600));
    }
    return NextResponse.json({ results });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
