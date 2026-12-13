import { NextResponse } from "next/server";
import { requireUser } from "@/lib/current-user";
import { calendarSP } from "@/lib/estrategia/calc";
import { loadCarteira } from "@/lib/estrategia/auditorias/run";
import { addDaysYmd, weekdayOf } from "@/lib/estrategia/demandas";
import { lerAgendados } from "@/lib/feedbacks/agendados";
import { publicUrl } from "@/lib/feedbacks/core";

// Etapa 340: aba Feedback (substituiu o calendário de Demandas). Devolve a carteira, os feedbacks enviados nesta semana
// (segunda a domingo, horário de Brasília) e os feedbacks com envio programado. As colunas (Pendentes / Enviados /
// Programados) e a meta da semana são calculadas na tela, com a prioridade e a marcação de sensível de agora.
const norm = (id: string) => String(id ?? "").replace(/^act_/, "").trim();

export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    const hoje = calendarSP().today;
    const wd = weekdayOf(hoje); // 0 = domingo
    const segunda = addDaysYmd(hoje, -((wd + 6) % 7));
    // Brasília é UTC-3 o ano todo: segunda 00:00 em Brasília = segunda 03:00 UTC
    const desde = `${segunda}T03:00:00.000Z`;

    const [carteira, sensRow, enviados, agendados] = await Promise.all([
      loadCarteira(supabase, user.id),
      supabase.from("user_ui_prefs").select("pref_value").eq("user_id", user.id).eq("pref_key", "contas_sensiveis").maybeSingle(),
      supabase.from("client_feedbacks").select("id, ad_account_id, sent_at, tipo").eq("user_id", user.id).eq("status", "enviado").gte("sent_at", desde).limit(3000),
      lerAgendados(supabase as never, user.id),
    ]);
    if (enviados.error) throw enviados.error;
    const sens = (sensRow.data?.pref_value && typeof sensRow.data.pref_value === "object" ? sensRow.data.pref_value : {}) as Record<string, boolean>;

    // programados: só os que ainda não saíram
    let programados: Array<{ id: string; ad_account_id: string; quando: string; resumo: string; titulo: string; grupo: string; rotina: boolean; verificado: boolean; prints: Array<{ path: string; url: string }>; dados?: unknown }> = [];
    if (agendados.length) {
      // Etapa 358: + verified_at (se a migration 0052 ainda não rodou, lê sem ele e tudo fica pré-aprovado)
      type Row = { id: string; ad_account_id: string; status: string; resumo: string | null; titulo: string | null; wa_group_name: string | null; prints?: Array<{ path: string }> | null; verified_at?: string | null; dados?: unknown };
      const cols = "id, ad_account_id, status, resumo, titulo, wa_group_name, prints";
      const ids = agendados.map((a) => a.id);
      // Dez/2026: + dados (números e ações do Relatório semanal, pra conferência no card) — sem a coluna, lê sem ele
      const comDados = await supabase.from("client_feedbacks").select(`${cols}, verified_at, dados`).eq("user_id", user.id).in("id", ids);
      let data = comDados.data as Row[] | null;
      if (comDados.error) {
        const first = await supabase.from("client_feedbacks").select(`${cols}, verified_at`).eq("user_id", user.id).in("id", ids);
        data = first.data as Row[] | null;
        if (first.error) data = (await supabase.from("client_feedbacks").select(cols).eq("user_id", user.id).in("id", ids)).data as Row[] | null;
      }
      const byId = new Map((data ?? []).map((f) => [f.id as string, f]));
      programados = agendados
        .filter((a) => byId.get(a.id) && byId.get(a.id)?.status !== "enviado")
        .map((a) => {
          const f = byId.get(a.id);
          // Etapa 361: o texto vai junto, pra ler/editar a mensagem programada (ex.: Rotina da manhã) no próprio card
          return { id: a.id, ad_account_id: norm(f?.ad_account_id as string), quando: a.quando, resumo: (f?.resumo as string | null) ?? "", titulo: (f?.titulo as string | null) ?? "", grupo: (f?.wa_group_name as string | null) ?? "", rotina: !!a.rotina, verificado: !!f?.verified_at,
            // Etapa 359: prints anexados no card (vão no WhatsApp com a mensagem de legenda)
            prints: (Array.isArray(f?.prints) ? f.prints : []).filter((p) => p?.path).map((p) => ({ path: p.path, url: publicUrl(supabase as never, p.path) ?? "" })),
            dados: f?.dados ?? undefined };
        });
    }

    return NextResponse.json({
      hoje,
      segunda,
      clientes: carteira.map((a) => ({
        id: a.id,
        name: a.name,
        responsible: a.responsible,
        priority: a.priority,
        sensivel: !!(sens[a.id] || sens[`act_${a.id}`]),
      })),
      enviados: (enviados.data ?? []).map((f) => ({ id: f.id as string, ad_account_id: norm(f.ad_account_id as string), sent_at: f.sent_at as string, manual: f.tipo === "manual" })),
      programados,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
