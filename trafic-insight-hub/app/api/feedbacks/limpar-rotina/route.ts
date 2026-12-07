import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";
import { gravarAgendados, lerAgendados } from "@/lib/feedbacks/agendados";

// Remove somente rascunhos ainda não enviados pela antiga Rotina da manhã.
// O quadro volta a mostrar esses clientes em Pendentes; o histórico enviado fica intacto.
export async function POST() {
  try {
    const { supabase, user } = await requireUser();
    const { data, error } = await supabase
      .from("client_feedbacks")
      .select("id")
      .eq("user_id", user.id)
      .ilike("titulo", "Rotina da manhã%")
      .neq("status", "enviado");
    if (error) throw error;

    const ids = (data ?? []).map((row) => String(row.id));
    if (ids.length) {
      const { error: deleteError } = await supabase
        .from("client_feedbacks")
        .delete()
        .eq("user_id", user.id)
        .in("id", ids)
        .neq("status", "enviado");
      if (deleteError) throw deleteError;
    }

    const fila = await lerAgendados(supabase as never, user.id);
    const filaLimpa = fila.filter((item) => !item.rotina && !ids.includes(item.id));
    if (filaLimpa.length !== fila.length) await gravarAgendados(supabase as never, user.id, filaLimpa);

    return NextResponse.json({ ok: true, removidas: ids.length, pendentes: ids.length });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
