import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";

// Etapa 358: marca/desmarca um feedback programado como VERIFICADO (aprovado). Sem marcação = pré-aprovado.
export async function POST(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    const b = (await request.json().catch(() => ({}))) as { id?: string; verificado?: boolean };
    const id = String(b.id ?? "");
    if (!id) throw new Error("Feedback não informado.");
    const on = b.verificado === true;
    const { data, error } = await supabase
      .from("client_feedbacks")
      .update({ verified_at: on ? new Date().toISOString() : null, verified_by: on ? (user.email ?? null) : null })
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id, verified_at")
      .maybeSingle();
    if (error) throw new Error(/verified_at/.test(error.message) ? "Rode a migration 0052_feedback_verificado.sql no Supabase." : error.message);
    if (!data) throw new Error("Feedback não encontrado.");
    return NextResponse.json({ ok: true, verified_at: data.verified_at });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
