import { NextResponse } from "next/server";
import { getAccess } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";

const KEY = "analise_performance_mensal";

async function masterOnly() {
  const access = await getAccess();
  if (access.role !== "master") throw new Error("SO_MASTER");
  return access;
}

export async function GET() {
  try {
    const { user } = await masterOnly();
    const db = await createClient();
    const { data, error } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", user.id).eq("pref_key", KEY).maybeSingle();
    if (error) throw error;
    return NextResponse.json({ value: data?.pref_value ?? {} });
  } catch (e) {
    const message = (e as Error).message;
    return NextResponse.json({ error: message }, { status: message === "SO_MASTER" ? 403 : 401 });
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await masterOnly();
    const { value } = (await request.json()) as { value?: unknown };
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Dados da análise inválidos.");
    const db = await createClient();
    const { error } = await db.from("user_ui_prefs").upsert({ user_id: user.id, pref_key: KEY, pref_value: value }, { onConflict: "user_id,pref_key" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = (e as Error).message;
    return NextResponse.json({ error: message }, { status: message === "SO_MASTER" ? 403 : 400 });
  }
}
