import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { readOfertasSnapshot } from "@/lib/offers/page-snapshot";
import { COLUNA_LABEL, faltandoNaLeitura } from "@/lib/offers/obrigatorias";
import { loadGestorNumbers, ROBO } from "@/lib/estrategia/auditorias/gestores";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText } from "@/lib/whatsapp/client";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Dez/2026: atalho "Avisar gestor" da aba Ofertas. Usa a ÚLTIMA LEITURA da tela (conjuntos ativos agora) e manda NA HORA,
// no WhatsApp pessoal do responsável da conta (Configurações → Gestores), quais ofertas cobradas estão sem conjunto ativo.
export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista pode avisar o gestor." }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { accountId?: unknown };
    const id = typeof body.accountId === "string" ? body.accountId.replace(/^act_/, "").trim() : "";
    if (!/^\d+$/.test(id) || !canSee(ctx, id)) return NextResponse.json({ error: "Conta inválida." }, { status: 400 });

    const { data: binds, error: bErr } = await ctx.db.from("account_bindings").select("ad_account_id, client_name, responsible, priority").eq("user_id", ctx.ownerId);
    if (bErr) throw bErr;
    const b = (binds ?? []).find((x) => String(x.ad_account_id).replace(/^act_/, "") === id);
    if (!b) return NextResponse.json({ error: "Conta não encontrada na carteira." }, { status: 404 });
    const responsible = (b.responsible as string | null)?.trim() || null;
    if (!responsible) return NextResponse.json({ error: "Essa conta está sem responsável na ficha." }, { status: 400 });

    const [snap, flagsRow, nums] = await Promise.all([
      readOfertasSnapshot(ctx.db, ctx.ownerId),
      ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.ownerId).eq("pref_key", "offer_flags").maybeSingle(),
      loadGestorNumbers(ctx.db, ctx.ownerId),
    ]);
    const acc = snap?.accounts.find((a) => a.id === id) as { activeCount?: Record<string, number> } | undefined;
    if (!acc?.activeCount) return NextResponse.json({ error: "Clique em \"Atualizar leitura\" antes de avisar." }, { status: 400 });
    const flags = (flagsRow.data?.pref_value ?? {}) as Record<string, { exame?: boolean }>;
    const missing = faltandoNaLeitura(acc.activeCount, b.priority as string | null, flags[id]);
    if (!missing.length) return NextResponse.json({ error: "Nenhuma oferta faltando nessa conta na última leitura." }, { status: 400 });

    const numero = nums.get(responsible.toLowerCase());
    if (!numero) return NextResponse.json({ error: `${responsible} está sem WhatsApp cadastrado (Configurações → Gestores).` }, { status: 400 });

    const texto = [
      `${ROBO} *Oferta sem conjunto ativo*`,
      "",
      `*${b.client_name ?? id}*`,
      `Falta ativar: ${missing.map((m) => (m === "geral" && b.priority === "inauguracao" ? "INAUGURACAO" : COLUNA_LABEL[m])).join(", ")}`,
      "",
      `Gerenciador: ${adsManagerUrl(id)}`,
    ].join("\n");
    const inst = await requireWhatsappInstance(ctx.db as never, ctx.ownerId);
    await sendText({ api_url: inst.api_url, token: inst.token }, numero, texto);
    return NextResponse.json({ ok: true, to: responsible });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
