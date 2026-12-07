import { NextResponse } from "next/server";
import { getAccess } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { cifrar, decifrar, testar } from "@/lib/ssotica/api";
import { donoDe } from "@/lib/ssotica/sync";
import { lojaValida, mesesDaTela, normLoja } from "@/lib/ssotica/shared";

// Aba Conversão. O token entra por aqui (PUT), é testado no ssOtica, criptografado e nunca mais volta pro navegador.
export const maxDuration = 60;

const ORIGENS_KEY = "ssotica_origens";

async function ctx() {
  const a = await getAccess();
  if (a.role === "gestor") throw new Error("Sem permissão.");
  return { db: createServiceClient(), userId: a.user.id };
}

function falha(e: unknown) {
  const m = (e as { message?: string })?.message ?? "Erro inesperado.";
  const semTabela = /ssotica_(lojas|mes)/.test(m) && /does not exist|schema cache/i.test(m);
  return NextResponse.json({ error: semTabela ? "Falta rodar o SQL 0061_ssotica_conversao.sql no Supabase." : m }, { status: 400 });
}

const contaDe = (v: unknown) => String(v ?? "").replace(/\D/g, "");

export async function GET() {
  try {
    const { db, userId } = await ctx();
    const desde = mesesDaTela(todayBrt()).fechados[2];
    const [l, m, o] = await Promise.all([
      db.from("ssotica_lojas").select("ad_account_id, loja, token_fim, last_sync_at, last_error").eq("user_id", userId),
      db.from("ssotica_mes").select("ad_account_id, mes, ate, vendas, faturamento, origens, leads, investimento").eq("user_id", userId).gte("mes", desde),
      db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", ORIGENS_KEY).maybeSingle(),
    ]);
    if (l.error) throw l.error;
    if (m.error) throw m.error;
    return NextResponse.json({
      lojas: l.data.map((x) => ({ conta: x.ad_account_id, loja: x.loja, fim: x.token_fim, syncAt: x.last_sync_at, erro: x.last_error })),
      meses: m.data.map((x) => ({
        conta: x.ad_account_id,
        mes: x.mes,
        ate: x.ate,
        vendas: Number(x.vendas),
        faturamento: Number(x.faturamento),
        origens: x.origens ?? [],
        leads: x.leads == null ? null : Number(x.leads),
        investimento: x.investimento == null ? null : Number(x.investimento),
      })),
      marcadas: o.data?.pref_value ?? {},
    });
  } catch (e) {
    return falha(e);
  }
}

// Salva uma loja (a tela manda uma por vez). Só grava se o ssOtica aceitar o token.
export async function PUT(request: Request) {
  try {
    const { db, userId } = await ctx();
    const b = (await request.json()) as { conta?: string; loja?: string; token?: string };
    const conta = contaDe(b.conta);
    const loja = normLoja(String(b.loja ?? ""));
    let token = String(b.token ?? "").trim().replace(/^Bearer\s+/i, "");
    if (!lojaValida(loja)) throw new Error("Preencha o CNPJ ou o Código da Licença.");
    const { data: cli, error: e1 } = await db.from("account_bindings").select("ad_account_id").eq("user_id", userId).in("ad_account_id", [conta, `act_${conta}`]).limit(1);
    if (e1) throw e1;
    if (!conta || !cli?.length) throw new Error("Cliente não encontrado na sua carteira.");
    const { data: ja, error: e2 } = await db.from("ssotica_lojas").select("loja, token_enc").eq("user_id", userId).eq("ad_account_id", conta).maybeSingle();
    if (e2) throw e2;
    if (!token && ja) token = decifrar(ja.token_enc as string, donoDe(userId, conta)); // só corrigiu o CNPJ
    if (!token) throw new Error("Falta o token.");
    if (!/^[\x21-\x7e]{8,4000}$/.test(token)) throw new Error("Token com espaço ou caractere estranho. Copie de novo.");
    await testar(token, loja, addDaysYmd(todayBrt(), -1));
    const { error } = await db.from("ssotica_lojas").upsert(
      { user_id: userId, ad_account_id: conta, loja, token_enc: cifrar(token, donoDe(userId, conta)), token_fim: token.slice(-4), last_error: null, updated_at: new Date().toISOString() },
      { onConflict: "user_id,ad_account_id" },
    );
    if (error) throw error;
    // Trocou de loja: os números guardados eram da outra.
    if (ja && ja.loja !== loja) {
      const { error: e3 } = await db.from("ssotica_mes").delete().eq("user_id", userId).eq("ad_account_id", conta);
      if (e3) throw e3;
    }
    return NextResponse.json({ ok: true, loja, fim: token.slice(-4) });
  } catch (e) {
    return falha(e);
  }
}

// Quais origens contam como rede social.
export async function PATCH(request: Request) {
  try {
    const { db, userId } = await ctx();
    const { marcadas } = (await request.json()) as { marcadas?: Record<string, unknown> };
    if (!marcadas || typeof marcadas !== "object" || Array.isArray(marcadas)) throw new Error("Dados inválidos.");
    const limpo = Object.fromEntries(Object.entries(marcadas).filter(([, v]) => typeof v === "boolean").slice(0, 500));
    const { error } = await db.from("user_ui_prefs").upsert({ user_id: userId, pref_key: ORIGENS_KEY, pref_value: limpo }, { onConflict: "user_id,pref_key" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return falha(e);
  }
}

// Apaga o token e os números da loja.
export async function DELETE(request: Request) {
  try {
    const { db, userId } = await ctx();
    const conta = contaDe(((await request.json()) as { conta?: string }).conta);
    for (const t of ["ssotica_mes", "ssotica_lojas"]) {
      const { error } = await db.from(t).delete().eq("user_id", userId).eq("ad_account_id", conta);
      if (error) throw error;
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return falha(e);
  }
}
