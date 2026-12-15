import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { readOfertasSnapshot } from "@/lib/offers/page-snapshot";
import { COLUNA_LABEL, faltandoNaLeitura } from "@/lib/offers/obrigatorias";
import { loadGestorNumbers } from "@/lib/estrategia/auditorias/gestores";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText } from "@/lib/whatsapp/client";
import { criarDemandas, type NovaDemanda, type OfertaKind } from "@/lib/estrategia/demandas-gestor";

// Dez/2026: atalho "Avisar gestor" da aba Ofertas (uma conta ou várias de uma vez). Usa a ÚLTIMA LEITURA da tela
// (conjuntos ativos agora) e manda NA HORA, no WhatsApp pessoal de cada responsável (Configurações → Gestores),
// UMA mensagem por gestor, curta: "A conta X está sem criativos de PROMO e EXAME no momento." + "Quando ativar, me avisa aqui."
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
    const demandas = new Map<string, NovaDemanda>(); // Dez/2026: cada aviso vira demanda (Relacionamento → Demandas)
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
      const nomes = missing.map((m) => (m === "geral" && b.priority === "inauguracao" ? "INAUGURAÇÃO" : COLUNA_LABEL[m]));
      const falta = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}` : nomes[0];
      const g = porGestor.get(numero) ?? { nome: responsible, numero, linhas: [], ids: [] };
      g.linhas.push(`A conta *${b.client_name ?? id}* está sem criativos de ${falta} no momento.`);
      g.ids.push(id);
      porGestor.set(numero, g);
      const kinds = missing.map((m) => (m === "geral" && b.priority === "inauguracao" ? "inauguracao" : m)) as OfertaKind[];
      demandas.set(id, { ad_account_id: id, client_name: (b.client_name as string | null) ?? null, responsavel: responsible, tipo: "oferta", titulo: `Ativar criativos de ${falta}`, alvo: { ofertas: kinds } });
    }

    if (porGestor.size) {
      const inst = await requireWhatsappInstance(ctx.db as never, ctx.ownerId);
      for (const g of porGestor.values()) {
        const texto = [...g.linhas, "", "Quando ativar, me avisa aqui."].join("\n");
        try {
          await sendText({ api_url: inst.api_url, token: inst.token }, g.numero, texto);
          for (const id of g.ids) results.push({ accountId: id, ok: true, to: g.nome });
        } catch (e) {
          for (const id of g.ids) results.push({ accountId: id, ok: false, error: `Falha ao enviar pra ${g.nome}: ${(e as Error).message}` });
        }
      }
    }
    const ok = results.filter((r) => r.ok);
    const novas = ok.map((r) => demandas.get(r.accountId)).filter((x): x is NovaDemanda => !!x);
    if (novas.length) await criarDemandas(ctx.db, ctx.ownerId, novas).catch(() => 0); // sem a tabela (SQL 0064) o aviso sai do mesmo jeito
    // compatível com o botão de uma conta só
    if (ids.length === 1 && !ok.length) return NextResponse.json({ error: results[0]?.error ?? "Não foi possível avisar." }, { status: 400 });
    return NextResponse.json({ ok: ok.length > 0, to: ok[0]?.to, results, gestores: [...porGestor.values()].map((g) => g.nome) });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
