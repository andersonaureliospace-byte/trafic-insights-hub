// Dez/2026 (20/12): o que a IA do relatório semanal sabe da CONVERSA com o cliente.
//  - resumo da semana (n8n "Resumo semanal das conversas", domingo 14h → tabela wa_resumos, sem prazo pra apagar)
//  - "Como chamar" e "Nota" da ficha do cliente (account_bindings.como_chamar / nota_relacionamento)
//  - nomes das pessoas do grupo (wa_contatos: digitado à mão > descoberto na conversa > nome do WhatsApp que parece nome)
// Tudo opcional: sem SQL 0067, sem grupo ou sem resumo, volta null e o relatório sai como antes.

import type { SupabaseClient } from "@supabase/supabase-js";

export interface ConversaCliente {
  resumo: string | null;
  comoChamar: string | null;
  nota: string | null;
  pessoas: string[];
}

const ORDEM_ORIGEM: Record<string, number> = { manual: 0, conversa: 1, whatsapp: 2 };

export async function conversaDoCliente(db: SupabaseClient, ownerId: string, accountId: string): Promise<ConversaCliente | null> {
  try {
    const id = String(accountId).replace(/^act_/, "");
    const { data: b } = await db
      .from("account_bindings")
      .select("*")
      .eq("user_id", ownerId)
      .in("ad_account_id", [id, `act_${id}`])
      .maybeSingle();
    const jid = (b?.wa_group_id as string | null) ?? null;
    const comoChamar = ((b?.como_chamar as string | null) ?? "").trim() || null;
    const nota = ((b?.nota_relacionamento as string | null) ?? "").trim() || null;
    let resumo: string | null = null;
    let pessoas: string[] = [];
    if (jid) {
      const desde = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
      const [r, c] = await Promise.all([
        db.from("wa_resumos").select("resumo, semana").eq("user_id", ownerId).eq("chat_jid", jid).gte("semana", desde).order("semana", { ascending: false }).limit(1),
        db.from("wa_contatos").select("nome, origem, atualizado_em").eq("user_id", ownerId).contains("grupos", [jid]).not("nome", "is", null),
      ]);
      const txt = String(r.data?.[0]?.resumo ?? "").trim();
      resumo = txt && !/^semana sem conversa relevante/i.test(txt) ? txt : null;
      const lista = ((c.data ?? []) as Array<{ nome: string; origem: string; atualizado_em: string }>)
        .sort((x, y) => (ORDEM_ORIGEM[x.origem] ?? 3) - (ORDEM_ORIGEM[y.origem] ?? 3) || y.atualizado_em.localeCompare(x.atualizado_em));
      pessoas = [...new Set(lista.map((p) => p.nome))].slice(0, 6);
    }
    if (!resumo && !comoChamar && !nota && !pessoas.length) return null;
    return { resumo, comoChamar, nota, pessoas };
  } catch {
    return null;
  }
}
