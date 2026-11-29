// Etapa 353: auditoria de nomenclatura dos NOVOS — campanhas, conjuntos e criativos criados depois que a auditoria foi ligada.
//   - A rotina do n8n (naming-fix-tick) faz a leitura de sempre e, com o resultado, grava em naming_pending o que nasceu fora
//     do padrão (e marca como resolvido o que já foi corrigido, pausado ou deixou de existir).
//   - O gestor responsável pela conta vê no popup do Hub e aprova a sugestão (o sistema renomeia na Meta).
//   - Horário de pico (08h–11h e 14h–16h, Brasília): o popup deixa "Ajustar depois". Fora do pico: obrigatório.
// O que existia antes de ligar continua só na aba "Padrão de nomes" (sem popup).

import type { SupabaseClient } from "@supabase/supabase-js";
import { normName } from "@/lib/naming/rules";
import type { NamingItem } from "@/lib/naming/scan";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any> | any;

const PREF_KEY = "naming_audit_start";

// Data a partir da qual "é novo". Na 1ª rodada grava agora (o que já existe não entra na auditoria).
export async function getAuditSince(db: Db, userId: string): Promise<string> {
  const { data } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", PREF_KEY).maybeSingle();
  const since = (data?.pref_value as { since?: string } | null)?.since;
  if (since && !Number.isNaN(Date.parse(since))) return since;
  const now = new Date().toISOString();
  const { error } = await db
    .from("user_ui_prefs")
    .upsert({ user_id: userId, pref_key: PREF_KEY, pref_value: { since: now }, updated_at: now }, { onConflict: "user_id,pref_key" });
  if (error) throw new Error(`Não consegui gravar o início da auditoria: ${error.message}`);
  return now;
}

export function isPeakNow(now: Date = new Date()): boolean {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(now));
  return (h >= 8 && h < 11) || (h >= 14 && h < 16);
}

export async function syncNamingPending(
  db: Db,
  userId: string,
  r: { since: string; items: NamingItem[]; fixed: Array<{ id: string; to: string }>; scannedIds: string[] },
): Promise<{ opened: number; resolved: number }> {
  const sinceMs = Date.parse(r.since);
  const fixedTo = new Map(r.fixed.map((f) => [f.id, f.to]));
  const now = new Date().toISOString();

  const rows: Record<string, unknown>[] = [];
  for (const it of r.items) {
    if (!it.created_time || Date.parse(it.created_time) < sinceMs) continue;
    const current = fixedTo.get(it.id) ?? it.current_name;
    // O ajuste automático (Cópia/idade/data) já deixou o nome igual à sugestão: nada a aprovar.
    if (it.suggestion && normName(current) === normName(it.suggestion)) continue;
    rows.push({
      user_id: userId,
      entity: it.entity,
      entity_id: it.id,
      ad_account_id: it.ad_account_id,
      client_name: it.client_name,
      current_name: current,
      suggestion: it.suggestion,
      problems: it.problems,
      needs_input: it.needsInput,
      entity_created_at: it.created_time,
      status: "pendente",
      error: null,
      resolved_by: null,
      resolved_at: null,
      updated_at: now,
    });
  }
  if (rows.length > 0) {
    const { error } = await db.from("naming_pending").upsert(rows, { onConflict: "user_id,entity_id" });
    if (error) throw new Error(`naming_pending: ${error.message} (rode a migration 0050_naming_pending.sql)`);
  }

  // Pendentes das contas lidas agora que não aparecem mais fora do padrão → resolvido (corrigido na mão, pausado ou apagado).
  let resolved = 0;
  if (r.scannedIds.length > 0) {
    const openIds = new Set(rows.map((x) => x.entity_id as string));
    const { data: open } = await db
      .from("naming_pending")
      .select("id, entity_id")
      .eq("user_id", userId)
      .eq("status", "pendente")
      .in("ad_account_id", r.scannedIds);
    const gone = ((open ?? []) as Array<{ id: string; entity_id: string }>).filter((o) => !openIds.has(o.entity_id)).map((o) => o.id);
    if (gone.length > 0) {
      await db.from("naming_pending").update({ status: "resolvido", resolved_by: "rotina", resolved_at: now, updated_at: now }).in("id", gone);
      resolved = gone.length;
    }
  }
  return { opened: rows.length, resolved };
}
