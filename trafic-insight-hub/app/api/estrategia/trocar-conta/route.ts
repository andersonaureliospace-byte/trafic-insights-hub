import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { createServiceClient } from "@/lib/supabase/server";
import { cifrar, decifrar } from "@/lib/ssotica/api";
import { donoDe } from "@/lib/ssotica/sync";

// Dez/2026: "Trocar conta de anúncio" na ficha do cliente. No Hub, o cliente é identificado pelo ID da conta de anúncio,
// então trocar = levar tudo que é do CLIENTE (ficha, verba, CPA ideal, responsável, prioridade, grupo, pagamento/saldo,
// sensível, ofertas, notas, descrição, feedbacks, solicitações, lembretes, tarefas, rotinas) do ID antigo pro novo.
// O histórico de números e os registros das automações continuam na conta antiga (são dados daquela conta na Meta).
//
// Cada tabela guarda o ID com ou sem "act_" — o formato de cada linha é mantido.
const TABELAS = [
  "account_bindings",
  "pix_accounts",
  "user_selected_accounts",
  "client_descriptions",
  "client_feedbacks",
  "estr_solicitacoes",
  "estr_lembretes",
  "estr_tarefas",
  "estr_rotinas",
  "demands",
] as const;
// Nessas, o ID é único por usuário: se a conta nova já tiver linha, a da antiga é descartada (fica a da nova).
const UNICAS = new Set(["account_bindings", "pix_accounts", "user_selected_accounts", "client_descriptions"]);

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

// Troca o ID dentro das preferências guardadas por conta ({ [conta]: … }) e em listas de IDs.
function remap(v: unknown, de: string, para: string): { v: unknown; mudou: boolean } {
  const ids = new Map([
    [de, para],
    [`act_${de}`, `act_${para}`],
  ]);
  if (Array.isArray(v)) {
    let mudou = false;
    const out = v.map((x) => {
      if (typeof x === "string" && ids.has(x)) {
        mudou = true;
        return ids.get(x);
      }
      if (x && typeof x === "object") {
        const r = remap(x, de, para);
        if (r.mudou) mudou = true;
        return r.v;
      }
      return x;
    });
    return { v: out, mudou };
  }
  if (v && typeof v === "object") {
    let mudou = false;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const nk = ids.get(k) ?? k;
      if (nk !== k) mudou = true;
      const r = remap(val, de, para);
      if (r.mudou) mudou = true;
      out[nk] = r.v;
    }
    return { v: out, mudou };
  }
  return { v, mudou: false };
}

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista troca a conta do cliente." }, { status: 403 });
    const body = (await request.json()) as { de?: string; para?: string };
    const de = digits(body.de);
    const para = digits(body.para);
    if (de.length < 6 || para.length < 6) throw new Error("ID de conta inválido.");
    if (de === para) throw new Error("A conta nova é igual à atual.");
    const { db, ownerId } = ctx;

    // A conta nova não pode já ser outro cliente da carteira.
    const { data: ja, error: eJa } = await db
      .from("account_bindings")
      .select("client_name, archived")
      .eq("user_id", ownerId)
      .in("ad_account_id", [para, `act_${para}`]);
    if (eJa) throw new Error(eJa.message);
    const ativo = (ja ?? []).find((b) => !b.archived);
    if (ativo) throw new Error(`A conta ${para} já é o cliente "${ativo.client_name || para}". Arquive esse cliente antes de trocar.`);

    const feito: string[] = [];
    const avisos: string[] = [];
    for (const t of TABELAS) {
      for (const [velho, novo] of [
        [de, para],
        [`act_${de}`, `act_${para}`],
      ]) {
        if (UNICAS.has(t)) {
          // se já existe linha da conta nova (ex.: ficha arquivada), ela sai pra dar lugar à do cliente
          const { data: temNovo } = await db.from(t).select("ad_account_id").eq("user_id", ownerId).in("ad_account_id", [para, `act_${para}`]).limit(1);
          const { data: temVelho } = await db.from(t).select("ad_account_id").eq("user_id", ownerId).eq("ad_account_id", velho).limit(1);
          if (temVelho?.length && temNovo?.length) {
            const { error } = await db.from(t).delete().eq("user_id", ownerId).in("ad_account_id", [para, `act_${para}`]);
            if (error) {
              avisos.push(`${t}: ${error.message}`);
              continue;
            }
          }
        }
        const { data, error } = await db.from(t).update({ ad_account_id: novo }).eq("user_id", ownerId).eq("ad_account_id", velho).select("ad_account_id");
        if (error) {
          // tabela que não existe nesse banco não é problema
          if (!/does not exist|schema cache/i.test(error.message)) avisos.push(`${t}: ${error.message}`);
          continue;
        }
        if (data?.length) feito.push(`${t} (${data.length})`);
      }
    }

    // Aba Conversão: o token e o faturamento são da loja, então vão junto (só o servidor mexe nessas tabelas).
    // O token é refeito porque a criptografia é presa ao ID da conta.
    try {
      const srv = createServiceClient();
      const { data: loja } = await srv.from("ssotica_lojas").select("token_enc").eq("user_id", ownerId).eq("ad_account_id", de).maybeSingle();
      if (loja) {
        const token_enc = cifrar(decifrar(loja.token_enc as string, donoDe(ownerId, de)), donoDe(ownerId, para));
        for (const t of ["ssotica_mes", "ssotica_lojas"]) {
          const del = await srv.from(t).delete().eq("user_id", ownerId).eq("ad_account_id", para);
          if (del.error) throw del.error;
          const up = await srv.from(t).update({ ad_account_id: para, ...(t === "ssotica_lojas" ? { token_enc } : {}) }).eq("user_id", ownerId).eq("ad_account_id", de);
          if (up.error) throw up.error;
        }
        feito.push("faturamento (ssOtica)");
      }
    } catch (e) {
      avisos.push(`faturamento (ssOtica): ${(e as Error).message}`);
    }

    // Grupos do WhatsApp ligados à conta (lista de contas por grupo).
    const { data: chats } = await db.from("wa_mirror_chats").select("id, ad_account_ids").eq("user_id", ownerId);
    for (const c of (chats ?? []) as Array<{ id: string; ad_account_ids: string[] | null }>) {
      const r = remap(c.ad_account_ids ?? [], de, para);
      if (!r.mudou) continue;
      const { error } = await db.from("wa_mirror_chats").update({ ad_account_ids: r.v }).eq("id", c.id);
      if (error) avisos.push(`wa_mirror_chats: ${error.message}`);
      else feito.push("grupo do WhatsApp");
    }

    // Preferências por conta (sensível, ofertas, notas, histórico de prioridade, cards vistos…).
    const { data: prefs, error: eP } = await db.from("user_ui_prefs").select("id, pref_key, pref_value").eq("user_id", ownerId);
    if (eP) avisos.push(`preferências: ${eP.message}`);
    for (const p of (prefs ?? []) as Array<{ id: string; pref_key: string; pref_value: unknown }>) {
      const r = remap(p.pref_value, de, para);
      if (!r.mudou) continue;
      const { error } = await db.from("user_ui_prefs").update({ pref_value: r.v }).eq("id", p.id);
      if (error) avisos.push(`${p.pref_key}: ${error.message}`);
      else feito.push(p.pref_key);
    }

    return NextResponse.json({ ok: true, de, para, feito, avisos });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
