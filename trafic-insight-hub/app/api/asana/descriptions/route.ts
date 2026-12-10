import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { withAsanaFor } from "@/lib/asana/scope";
import { asanaConfigured } from "@/lib/asana/priority-sync";
import { getLiveHtml, sendDescriptionToAsana, sendHtmlToAsana, syncDescriptionsFromAsana } from "@/lib/asana/descriptions";

// Etapa 115: aba "Descrição".
// GET   -> linhas já sincronizadas (uma por cliente) + se o Asana está configurado.
// PATCH -> salva o rascunho de um cliente ({ ad_account_id, draft }); draft = null descarta.
// POST  -> { action: "sync" } atualiza do Asana agora; { action: "send", ad_account_id, force? } envia
//          o rascunho do cliente pro Asana (substitui a descrição).
//          { action: "html", ad_account_id } lê o texto COM formatação (html_notes) da tarefa;
//          { action: "send_html", ad_account_id, html, force? } envia o texto com formatação (Foco).
export async function GET() {
  try {
    const ctx = await getHubCtx();
    const { data, error } = await ctx.db.from("client_descriptions").select("*").eq("user_id", ctx.ownerId);
    if (error) throw error;
    const rows = (data ?? []).filter((row) => canSee(ctx, row.ad_account_id as string));
    return NextResponse.json({ rows, configured: await withAsanaFor(ctx.db as never, ctx.ownerId, async () => asanaConfigured()) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    if ((await getHubCtx()).isGestor) return NextResponse.json({ error: "Só o estrategista pode editar a descrição do cliente." }, { status: 403 });
    const { supabase, user } = await requireUser();
    const body = (await request.json()) as { ad_account_id?: string; draft?: string | null };
    const accountId = String(body.ad_account_id ?? "").trim();
    if (!accountId) throw new Error("ad_account_id é obrigatório.");
    const draft = body.draft == null ? null : String(body.draft);
    const { data: existing, error: findErr } = await supabase
      .from("client_descriptions")
      .select("ad_account_id")
      .eq("user_id", user.id)
      .eq("ad_account_id", accountId)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) throw new Error("Clique em \"Atualizar do Asana\" antes de editar esse cliente.");
    const { error } = await supabase
      .from("client_descriptions")
      .update({ draft, updated_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .eq("ad_account_id", accountId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    if ((await getHubCtx()).isGestor) return NextResponse.json({ error: "Só o estrategista pode atualizar ou enviar descrições ao Asana." }, { status: 403 });
    const { supabase, user } = await requireUser();
    const body = (await request.json()) as { action?: string; ad_account_id?: string; force?: boolean; html?: string };
    if (body.action === "sync") {
      const summary = await withAsanaFor(supabase as never, user.id, () => syncDescriptionsFromAsana(supabase, user.id));
      return NextResponse.json({ summary });
    }
    if (body.action === "send") {
      const accountId = String(body.ad_account_id ?? "").trim();
      if (!accountId) throw new Error("ad_account_id é obrigatório.");
      const result = await withAsanaFor(supabase as never, user.id, () => sendDescriptionToAsana(supabase, user.id, accountId, { force: Boolean(body.force) }));
      return NextResponse.json(result);
    }
    if (body.action === "html") {
      const accountId = String(body.ad_account_id ?? "").trim();
      if (!accountId) throw new Error("ad_account_id é obrigatório.");
      const live = await withAsanaFor(supabase as never, user.id, () => getLiveHtml(supabase, user.id, accountId));
      return NextResponse.json({ html: live?.html ?? null, notes: live?.notes ?? null });
    }
    if (body.action === "send_html") {
      const accountId = String(body.ad_account_id ?? "").trim();
      if (!accountId) throw new Error("ad_account_id é obrigatório.");
      if (typeof body.html !== "string" || body.html.length > 60000) throw new Error("Texto inválido ou grande demais.");
      const html = body.html;
      const result = await withAsanaFor(supabase as never, user.id, () => sendHtmlToAsana(supabase, user.id, accountId, html, { force: Boolean(body.force) }));
      return NextResponse.json(result);
    }
    throw new Error("action inválida.");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
