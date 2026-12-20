import { NextResponse } from "next/server";
import { registrarPrioridades } from "@/lib/estrategia/prioridade-hist";
import { requireUser } from "@/lib/current-user";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { spDate } from "@/lib/meta/client";

export async function GET() {
  try {
    // Etapa 352: gestor → só as contas em que ele é o Responsável (da carteira do estrategista)
    const ctx = await getHubCtx();
    const { data: all, error } = await ctx.db
      .from("account_bindings")
      .select("*")
      .eq("user_id", ctx.ownerId);
    if (error) throw error;
    const data = (all ?? []).filter((b) => canSee(ctx, b.ad_account_id as string));

    // Coluna "Otimizado" de Acompanhamento reseta sozinha à meia-noite (BRT):
    // uma marcação só vale "hoje" se optimized_date bater com o dia de hoje
    // em BRT — de um dia pro outro, a leitura já devolve não-otimizado de
    // novo sem precisar apagar nada no banco.
    const todayBRT = spDate(new Date());
    // Etapa 83: a coluna Otimizado de Acompanhamento de metas tem a própria
    // marcação (tab_optimized), com a mesma regra de reset diário e sem nenhuma
    // ligação com a de Acompanhamento.
    const bindings = (data ?? []).map((b) => ({
      ...b,
      optimized: b.optimized && b.optimized_date === todayBRT,
      tab_optimized: !!b.tab_optimized && b.tab_optimized_date === todayBRT,
      // Etapa 226: "Otimizar" (não reseta à meia-noite). Se já está Otimizado hoje, vale o Otimizado.
      to_optimize: !!b.to_optimize && !(b.optimized && b.optimized_date === todayBRT),
    }));
    const visibleBindings = ctx.isGestor
      ? bindings.map(({ cpa_90d: _cpa90d, cpa_90d_exact: _cpa90dExact, cpa_90d_results: _cpa90dResults, cpa_90d_period: _cpa90dPeriod, cpa_90d_at: _cpa90dAt, ...binding }) => binding)
      : bindings;
    return NextResponse.json({ bindings: visibleBindings });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

// Upsert de um binding (cliente/metas/whatsapp) por conta de anúncio.
export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const ctx = await getHubCtx();
    const fichaFields = [
      "client_name", "cpa_target", "monthly_investment", "daily_investment_target", "priority",
      "wa_group_id", "wa_group_name", "meta_leads", "whatsapp_contact", "whatsapp_contact_2",
      "como_chamar", "nota_relacionamento",
      "address", "responsible", "client_since", "active", "archived",
    ];
    if (ctx.isGestor && fichaFields.some((key) => key in body)) {
      return NextResponse.json({ error: "A ficha é somente para visualização do gestor. Peça ao estrategista para alterar esses dados." }, { status: 403 });
    }
    let supabase = ctx.db;
    let userId = ctx.ownerId;
    if (ctx.isGestor) {
      const permittedFields = new Set(["ad_account_id", "tab_optimized"]);
      if (Object.keys(body).some((key) => !permittedFields.has(key)) || !("tab_optimized" in body)) {
        return NextResponse.json({ error: "O gestor pode atualizar apenas a marcação diária de otimizado." }, { status: 403 });
      }
    } else {
      const auth = await requireUser();
      supabase = auth.supabase;
      userId = auth.user.id;
    }
    const ad_account_id = String(body.ad_account_id ?? "").trim();
    if (!ad_account_id) throw new Error("ad_account_id é obrigatório.");
    if (ctx.isGestor && !canSee(ctx, ad_account_id)) return NextResponse.json({ error: "Sem permissão pra essa conta." }, { status: 403 });

    const patch: Record<string, unknown> = { user_id: userId, ad_account_id, updated_at: new Date().toISOString() };
    for (const key of [
      "client_name",
      "cpa_target",
      "monthly_investment",
      "daily_investment_target",
      "priority",
      "wa_group_id",
      "wa_group_name",
      "meta_leads",
      "whatsapp_contact",
      "whatsapp_contact_2", // nov/2026: segundo WhatsApp do cliente (SQL 0048)
      "como_chamar", // dez/2026: relatório semanal personalizado (SQL 0067)
      "nota_relacionamento",
      "address",
      "sort_order",
      // Etapa 238: ficha do cliente no Hub estratégico.
      "responsible",
      "client_since",
    ]) {
      if (key in body) patch[key] = body[key];
    }

    // Etapa 131: cliente ativo/desativado (padrão = ativo). Só booleano.
    if ("active" in body) patch.active = body.active !== false;

    // Etapa 238: arquivar cliente (Hub estratégico). Arquivado também fica desativado (sai das automações);
    // trazer de volta reativa.
    if ("archived" in body) {
      patch.archived = !!body.archived;
      patch.active = !body.archived;
    }

    // "Otimizado" tem regra própria (não entra no loop genérico acima): é só
    // um liga/desliga, sem motivo — a data de referência é sempre calculada
    // aqui no servidor (nunca confia na data que o navegador mandaria) — é
    // ela que a leitura usa pra saber se a marcação ainda vale hoje.
    if ("optimized" in body) {
      const optimized = !!body.optimized;
      patch.optimized = optimized;
      patch.optimized_date = optimized ? spDate(new Date()) : null;
    }

    // Etapa 226: 3º estado "Otimizar". Marcar Otimizar tira o Otimizado (e vice-versa, quem manda os dois é a tela).
    if ("to_optimize" in body) {
      patch.to_optimize = !!body.to_optimize;
      if (body.to_optimize) {
        patch.optimized = false;
        patch.optimized_date = null;
      }
    }

    // Etapa 83: marcação da coluna Otimizado de Acompanhamento de metas — mesma
    // regra, colunas próprias.
    if ("tab_optimized" in body) {
      const tabOptimized = !!body.tab_optimized;
      patch.tab_optimized = tabOptimized;
      patch.tab_optimized_date = tabOptimized ? spDate(new Date()) : null;
    }

    // Etapa 330: guarda a mudança de prioridade (o feedback com IA ajusta o tom: subiu = urgência, desceu = mais calmo)
    let prioAntes: string | null | undefined;
    if ("priority" in body) {
      const bare = ad_account_id.replace(/^act_/, "");
      const { data: cur } = await supabase.from("account_bindings").select("priority").eq("user_id", userId).in("ad_account_id", [bare, `act_${bare}`]).limit(1).maybeSingle();
      prioAntes = (cur?.priority as string | null | undefined) ?? null;
    }

    const { error } = await supabase.from("account_bindings").upsert(patch, { onConflict: "user_id,ad_account_id" });
    if (error) {
      if (/responsible|client_since|archived/.test(error.message)) {
        throw new Error("Rode o SQL supabase/migrations/0041_hub_estrategico.sql no Supabase pra ativar a ficha do Hub estratégico.");
      }
      if (/to_optimize/.test(error.message)) {
        throw new Error("Rode o SQL supabase/migrations/0040_to_optimize.sql no Supabase pra ativar o \"Otimizar\".");
      }
      throw error;
    }
    if (prioAntes !== undefined) {
      await registrarPrioridades(supabase, userId, [{ conta: ad_account_id, de: prioAntes, para: (body.priority as string | null) ?? null }], "manual");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
