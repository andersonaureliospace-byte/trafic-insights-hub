import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";

// Etapa 377: Lembretes (cliente + observação + data prevista). Na data, aparece no sino do Hub (sem WhatsApp).
//   GET                                                   → abertos + concluídos dos últimos 30 dias
//   POST   { ad_account_id?, client_name, observacao, data_prevista }
//   PATCH  { id, concluido?, data_prevista?, observacao? }
//   DELETE ?id=
const COLS = "id, ad_account_id, client_name, observacao, data_prevista, concluido, created_at";
const YMD = /^\d{4}-\d{2}-\d{2}$/;

async function ctxOuErro() {
  const ctx = await getHubCtx();
  if (ctx.isGestor) throw new Error("Sem permissão.");
  return ctx;
}

export async function GET() {
  try {
    const { db, ownerId } = await ctxOuErro();
    const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [abertos, feitos] = await Promise.all([
      db.from("estr_lembretes").select(COLS).eq("user_id", ownerId).eq("concluido", false).order("data_prevista", { ascending: true }).limit(500),
      db.from("estr_lembretes").select(COLS).eq("user_id", ownerId).eq("concluido", true).gte("concluido_at", desde).order("concluido_at", { ascending: false }).limit(200),
    ]);
    if (abertos.error) {
      if (/estr_lembretes/.test(abertos.error.message)) throw new Error("Rode o SQL supabase/migrations/0059_solicitacoes_lembretes.sql no Supabase.");
      throw abertos.error;
    }
    return NextResponse.json({ lembretes: [...(abertos.data ?? []), ...(feitos.data ?? [])] });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const { db, ownerId } = await ctxOuErro();
    const b = (await request.json().catch(() => ({}))) as { ad_account_id?: string | null; client_name?: string; observacao?: string; data_prevista?: string };
    const nome = String(b.client_name ?? "").trim();
    const obs = String(b.observacao ?? "").trim();
    if (!nome) throw new Error("Escolha o cliente.");
    if (!obs) throw new Error("Escreva a observação.");
    if (!YMD.test(String(b.data_prevista ?? ""))) throw new Error("Escolha a data prevista.");
    const conta = b.ad_account_id ? String(b.ad_account_id).replace(/^act_/, "") : null;
    const { data, error } = await db
      .from("estr_lembretes")
      .insert({ user_id: ownerId, ad_account_id: conta, client_name: nome.slice(0, 200), observacao: obs.slice(0, 2000), data_prevista: b.data_prevista })
      .select(COLS)
      .single();
    if (error) throw error;
    return NextResponse.json({ lembrete: data });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { db, ownerId } = await ctxOuErro();
    const b = (await request.json().catch(() => ({}))) as { id?: string; concluido?: boolean; data_prevista?: string; observacao?: string };
    if (!b.id) throw new Error("Falta o id.");
    const patch: Record<string, unknown> = {};
    if (typeof b.concluido === "boolean") {
      patch.concluido = b.concluido;
      patch.concluido_at = b.concluido ? new Date().toISOString() : null;
    }
    if (b.data_prevista !== undefined) {
      if (!YMD.test(String(b.data_prevista))) throw new Error("Data inválida.");
      patch.data_prevista = b.data_prevista;
    }
    if (b.observacao !== undefined) {
      const obs = String(b.observacao).trim();
      if (!obs) throw new Error("A observação não pode ficar vazia.");
      patch.observacao = obs.slice(0, 2000);
    }
    if (Object.keys(patch).length === 0) throw new Error("Nada pra mudar.");
    const { data, error } = await db.from("estr_lembretes").update(patch).eq("id", b.id).eq("user_id", ownerId).select(COLS).single();
    if (error) throw error;
    return NextResponse.json({ lembrete: data });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { db, ownerId } = await ctxOuErro();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new Error("Falta o id.");
    const { error } = await db.from("estr_lembretes").delete().eq("id", id).eq("user_id", ownerId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
