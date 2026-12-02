import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";
import { fecharTarefaFeedback } from "@/lib/feedbacks/enviar";
import { gravarAgendados, lerAgendados } from "@/lib/feedbacks/agendados";
import { FEEDBACK_COLUMNS, type FeedbackRow } from "@/lib/feedbacks/core";

// Dez/2026: botão "Enviei manualmente" da aba Feedback — o feedback foi mandado por fora do Hub (direto no WhatsApp).
// Não manda nada pro cliente: só registra como enviado agora (conta na meta da semana e vai pra coluna Enviados).
//   { id }                              → feedback programado (ex.: Rotina da manhã): sai da fila e vira enviado
//   { ad_account_id, client_name }      → cliente pendente sem feedback criado: cria um registro já enviado
// tipo = "manual" marca que foi enviado na mão (aparece "enviado manualmente" no card).
export async function POST(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    const b = (await request.json().catch(() => ({}))) as { id?: string; ad_account_id?: string; client_name?: string };
    const now = new Date().toISOString();

    if (b.id) {
      const id = String(b.id);
      const fila = await lerAgendados(supabase as never, user.id);
      if (fila.some((a) => a.id === id)) await gravarAgendados(supabase as never, user.id, fila.filter((a) => a.id !== id));
      const { data, error } = await supabase
        .from("client_feedbacks")
        .update({ status: "enviado", tipo: "manual", sent_at: now, send_error: null, updated_at: now })
        .eq("id", id)
        .eq("user_id", user.id)
        .select(FEEDBACK_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Feedback não encontrado.");
      await fecharTarefaFeedback(supabase as never, user.id, data as FeedbackRow, undefined).catch(() => null);
      return NextResponse.json({ ok: true });
    }

    const conta = String(b.ad_account_id ?? "").replace(/^act_/, "").trim();
    if (!conta) throw new Error("Falta a conta do cliente.");
    const { data, error } = await supabase
      .from("client_feedbacks")
      .insert({
        user_id: user.id,
        ad_account_id: conta,
        client_name: String(b.client_name ?? "").slice(0, 200),
        titulo: "Enviado manualmente",
        status: "enviado",
        tipo: "manual",
        sent_at: now,
      })
      .select(FEEDBACK_COLUMNS)
      .single();
    if (error) throw error;
    await fecharTarefaFeedback(supabase as never, user.id, data as FeedbackRow, undefined).catch(() => null);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
