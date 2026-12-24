// Dez/2026 (24/12): pausa programada dos avisos da EQUIPE — o que o Hub manda sozinho no grupo interno e no WhatsApp dos
// gestores. As automações seguem rodando (conferem, pausam, viram tarefa); só a mensagem não sai. O que for achado
// durante a pausa NÃO fica acumulado pra depois. Não mexe em: mensagens pros clientes, avisos no WhatsApp do próprio
// estrategista e o que ele manda clicando (Cobrar gestor, Disparos…).
// Guardado em user_ui_prefs (chave "avisos_equipe") = { de, ate }. A volta é pela data: não depende de nenhum agendamento.
import type { SupabaseClient } from "@supabase/supabase-js";

export const AVISOS_EQUIPE_KEY = "avisos_equipe";

export interface PausaAvisos {
  de: string; // ISO — quando começa
  ate: string | null; // ISO — quando volta sozinho (null = até ativar à mão)
}

export function lerPausa(v: unknown): PausaAvisos | null {
  const p = v as Partial<PausaAvisos> | null;
  if (!p || typeof p !== "object" || typeof p.de !== "string" || Number.isNaN(Date.parse(p.de))) return null;
  if (p.ate != null && (typeof p.ate !== "string" || Number.isNaN(Date.parse(p.ate)))) return null;
  return { de: p.de, ate: p.ate ?? null };
}

export function situacaoPausa(p: PausaAvisos | null, now = Date.now()): "ativos" | "agendada" | "pausados" {
  if (!p || (p.ate && Date.parse(p.ate) <= now)) return "ativos";
  return Date.parse(p.de) > now ? "agendada" : "pausados";
}

// Se a leitura falhar, os avisos seguem saindo (melhor um aviso a mais do que perder um pagamento recusado).
export async function avisosEquipePausados(db: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const { data, error } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", AVISOS_EQUIPE_KEY).maybeSingle();
    if (error) throw error;
    return situacaoPausa(lerPausa(data?.pref_value)) === "pausados";
  } catch (e) {
    console.error("avisos-equipe: leitura", (e as Error).message);
    return false;
  }
}
