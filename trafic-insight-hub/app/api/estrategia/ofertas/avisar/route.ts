import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { readOfertasSnapshot } from "@/lib/offers/page-snapshot";
import { COLUNA_LABEL, faltandoNaLeitura } from "@/lib/offers/obrigatorias";
import { loadGestorNumbers, ROBO } from "@/lib/estrategia/auditorias/gestores";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText } from "@/lib/whatsapp/client";
import { adsManagerUrl } from "@/lib/meta/ads-manager-link";

// Dez/2026: atalho "Avisar gestor" da aba Ofertas (uma conta ou várias de uma vez). Usa a ÚLTIMA LEITURA da tela
// (conjuntos ativos agora) e manda NA HORA, no WhatsApp pessoal de cada responsável (Configurações → Gestores),
// UMA mensagem por gestor com todas as contas dele que estão sem alguma oferta cobrada + o link do Gerenciador.
type Result = { accountId: string; ok: boolean; to?: string; error?: string };

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista pode avisar o gestor." }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { accountId?: unknown; accountIds?: unknown };
    const raw = Array.isArray(body.accountIds) ? body.accountIds : body.accountId != null ? [body.accountId] : [];
    const ids = [...new Set(raw.filter((x): x is string => typeof x === "string").map((x) => x.replace(/^act_/, "").trim()))].filter((x) => /^\d+$/.test(x) && canSee(ctx, x)).slice(0, 100);
    if (!ids.length) return NextResponse.json({ error: "Nenhuma conta válida selecionada." }, { status: 400 });

    const [bindsRes, snap, flagsRow, nums] = await Promise.all([
      ctx.db.from("account_bindings").select("ad_account_id, client_name, responsible, priority").eq("user_id", ctx.ownerId),
      readOfertasSnapshot(ctx.db, ctx.ownerId),
      ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.ownerId).eq("pref_key", "offer_flags").maybeSingle(),
      loadGestorNumbers(ctx.db, ctx.ownerId),
    ]);
    if (bindsRes.error) throw bindsRes.error;
    const binds = new Map((bindsRes.data ?? []).map((b) => [String(b.ad_account_id).replace(/^act_/, ""), b]));
    const flags = (flagsRow.data?.pref_value ?? {}) as Record<string, { exame?: boolean }>;

    const results: Result[] = [];
    const porGestor = new Map<string, { nome: string; numero: string; linhas: string[]; ids: string[] }>();
    for (const id of ids) {
      const b = binds.get(id);
      if (!b) { results.push({ accountId: id, ok: false, error: "Conta não encontrada na carteira." }); continue; }
      const responsible = (b.responsible as string | null)?.trim() || null;
      if (!responsible) { results.push({ accountId: id, ok: false, error: "Conta sem responsável na ficha." }); continue; }
      const acc = snap?.accounts.find((a) => a.id === id) as { activeCount?: Record<string, number> } | undefined;
      if (!acc?.activeCount) { results.push({ accountId: id, ok: false, error: "Sem leitura nova — clique em Atualizar leitura." }); continue; }
      const missing = faltandoNaLeitura(acc.activeCount, b.priority as string | null, flags[id]);
      if (!missing.length) { results.push({ accountId: id, ok: false, error: "Nenhuma oferta faltando na última leitura." }); continue; }
      const numero = nums.get(responsible.toLowerCase());
      if (!numero) { results.push({ accountId: id, ok: false, error: `${responsible} sem WhatsApp cadastrado (Configurações → Gestores).` }); continue; }
      const falta = missing.map((m) => (m === "geral" && b.priority === "inauguracao" ? "INAUGURACAO" : COLUNA_LABEL[m])).join(", ");
      const g = porGestor.get(numero) ?? { nome: responsible, numero, linhas: [], ids: [] };
      g.linhas.push(`• *${b.client_name ?? id}* — falta ativar: ${falta}\n  ${adsManagerUrl(id)}`);
      g.ids.push(id);
      porGestor.set(numero, g);
    }

    if (porGestor.size) {
      const inst = await requireWhatsappInstance(ctx.db as never, ctx.ownerId);
      for (const g of porGestor.values()) {
        const texto = [`${ROBO} *Ofertas sem conjunto ativo*`, "", ...g.linhas].join("\n");
        try {
          await sendText({ api_url: inst.api_url, token: inst.token }, g.numero, texto);
          for (const id of g.ids) results.push({ accountId: id, ok: true, to: g.nome });
        } catch (e) {
          for (const id of g.ids) results.push({ accountId: id, ok: false, error: `Falha ao enviar pra ${g.nome}: ${(e as Error).message}` });
        }
      }
    }
    const ok = results.filter((r) => r.ok);
    // compatível com o botão de uma conta só
    if (ids.length === 1 && !ok.length) return NextResponse.json({ error: results[0]?.error ?? "Não foi possível avisar." }, { status: 400 });
    return NextResponse.json({ ok: ok.length > 0, to: ok[0]?.to, results, gestores: [...porGestor.values()].map((g) => g.nome) });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
