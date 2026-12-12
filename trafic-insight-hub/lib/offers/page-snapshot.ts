// Dez/2026: última leitura da aba Ofertas guardada no Supabase (tabela genérica meta_insights_cache, chave "ofertas_tela").
// A tela abre com este retrato na hora; a Meta só é lida de novo no botão "Atualizar leitura" (ou ↻ de uma conta).
// Fica no banco (não no navegador) porque o Hub é usado em mais de um navegador/computador.

import type { SupabaseClient } from "@supabase/supabase-js";

const KEY = "ofertas_tela";

type AccountLike = { id: string; name: string; pending: Array<{ id: string }>; examExpected: boolean };
export interface OfertasSnapshot<A extends AccountLike = AccountLike> {
  range: unknown;
  scannedAt: string;
  accounts: A[];
  failed: Array<{ id: string; name: string; error: string }>;
}

export async function readOfertasSnapshot(db: SupabaseClient, userId: string): Promise<OfertasSnapshot | null> {
  try {
    const { data, error } = await db.from("meta_insights_cache").select("payload").eq("user_id", userId).eq("cache_key", KEY).maybeSingle();
    if (error) throw error;
    const payload = data?.payload as OfertasSnapshot | undefined;
    return payload && Array.isArray(payload.accounts) ? payload : null;
  } catch (e) {
    console.error("ofertas snapshot read err", (e as Error).message);
    return null;
  }
}

export async function writeOfertasSnapshot(db: SupabaseClient, userId: string, snap: OfertasSnapshot): Promise<void> {
  const { error } = await db
    .from("meta_insights_cache")
    .upsert(
      { user_id: userId, cache_key: KEY, payload: snap, expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() },
      { onConflict: "user_id,cache_key" },
    );
  if (error) console.error("ofertas snapshot write err", error.message);
}

// Leitura de UMA conta: troca só ela no retrato guardado (as outras ficam como estavam).
export function mergeOfertasSnapshot(cur: OfertasSnapshot | null, fresh: OfertasSnapshot): OfertasSnapshot {
  if (!cur) return fresh;
  const changed = new Set([...fresh.accounts.map((a) => a.id), ...fresh.failed.map((f) => f.id)]);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "pt-BR");
  return {
    ...cur,
    accounts: [...cur.accounts.filter((a) => !changed.has(a.id)), ...fresh.accounts].sort(byName),
    failed: [...cur.failed.filter((f) => !changed.has(f.id)), ...fresh.failed].sort(byName),
  };
}

// Depois de renomear em massa: tira do retrato os conjuntos que já foram renomeados.
export async function dropPendingFromSnapshot(db: SupabaseClient, userId: string, done: Array<{ accountId: string; adsetId: string }>) {
  if (!done.length) return;
  const cur = await readOfertasSnapshot(db, userId);
  if (!cur) return;
  const keys = new Set(done.map((d) => `${d.accountId}:${d.adsetId}`));
  cur.accounts = cur.accounts.map((a) => ({ ...a, pending: a.pending.filter((p) => !keys.has(`${a.id}:${p.id}`)) }));
  await writeOfertasSnapshot(db, userId, cur);
}
