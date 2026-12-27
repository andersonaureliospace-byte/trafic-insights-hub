import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";
import { calendarSP } from "@/lib/estrategia/calc";

// Dez/2026 (Início → Resolver agora): em quais contas a auditoria "CPA alto no dia" (11h30 e 15h30) apontou CPA alto hoje.
// Só lê o que a auditoria já gravou, nada da Meta. Usa a hora em que apontou (created_at): com os avisos da equipe
// pausados o item também ganha sent_at, então sent_at não prova que a mensagem saiu.
export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    const { data, error } = await supabase
      .from("estr_digest_items")
      .select("ad_account_id, created_at")
      .eq("user_id", user.id)
      .eq("check_id", "cpa_dia")
      .gte("created_at", `${calendarSP().today}T00:00:00-03:00`)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    const avisos: Record<string, string[]> = {};
    for (const r of data ?? []) {
      const id = String(r.ad_account_id).replace(/^act_/, "");
      (avisos[id] ??= []).push(r.created_at as string);
    }
    return NextResponse.json({ avisos });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
