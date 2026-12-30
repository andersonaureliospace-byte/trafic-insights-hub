import { NextResponse } from "next/server";
import { getHubCtx } from "@/lib/hub-context";
import { linkDaCarteira, trocarLink } from "@/lib/estrategia/adesao-link";
import { loadGestorNumbers } from "@/lib/estrategia/auditorias/gestores";
import { sendText } from "@/lib/whatsapp/client";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";

// Dez/2026: link externo da Adesão, pros gestores preencherem (só o estrategista).
//   GET → o link (cria na primeira vez) e os gestores com contas ativas
//   POST { acao: "trocar" } → o link antigo para de abrir
//   POST { acao: "enviar", gestores, texto } → manda no WhatsApp de cada gestor escolhido
export const maxDuration = 60;
type Ctx = Awaited<ReturnType<typeof getHubCtx>>;
const url = (token: string) => `${(process.env.NEXT_PUBLIC_APP_URL || "https://trafic-insight-hub.vercel.app").replace(/\/+$/, "")}/adesao/${token}`;

async function gestores(ctx: Ctx) {
  const [nums, { data, error }] = await Promise.all([
    loadGestorNumbers(ctx.db, ctx.ownerId),
    ctx.db.from("account_bindings").select("responsible, archived, active").eq("user_id", ctx.ownerId),
  ]);
  if (error) throw new Error(error.message);
  const nomes = new Set((data ?? []).filter((b) => !b.archived && b.active !== false).map((b) => String(b.responsible ?? "").trim()).filter(Boolean));
  return [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")).map((nome) => ({ nome, numero: nums.get(nome.toLowerCase()) ?? null }));
}

async function tratar(f: (ctx: Ctx) => Promise<Response>) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista mexe no link." }, { status: 403 });
    return await f(ctx);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export const GET = () =>
  tratar(async (ctx) => {
    const token = await linkDaCarteira(ctx.db, ctx.ownerId);
    return NextResponse.json({ url: url(token), gestores: (await gestores(ctx)).map((g) => ({ nome: g.nome, final: g.numero?.slice(-4) ?? null })) });
  });

export const POST = (request: Request) =>
  tratar(async (ctx) => {
    const b = (await request.json().catch(() => ({}))) as { acao?: string; gestores?: unknown; texto?: string };
    if (b.acao === "trocar") return NextResponse.json({ url: url(await trocarLink(ctx.db, ctx.ownerId)) });
    if (b.acao !== "enviar") throw new Error("Ação desconhecida.");
    const pedidos = new Set((Array.isArray(b.gestores) ? b.gestores : []).map(String));
    const alvo = (await gestores(ctx)).filter((g) => pedidos.has(g.nome));
    if (!alvo.length) throw new Error("Escolha pelo menos um gestor.");
    const texto = String(b.texto ?? "").trim().slice(0, 2000);
    const link = url(await linkDaCarteira(ctx.db, ctx.ownerId));
    const inst = await requireWhatsappInstance(ctx.db as never, ctx.ownerId);
    const enviados: string[] = [];
    const erros: string[] = [];
    for (const g of alvo) {
      try {
        if (!g.numero) throw new Error("sem WhatsApp cadastrado em Gestores");
        if (enviados.length) await new Promise((r) => setTimeout(r, 2000));
        await sendText({ api_url: inst.api_url, token: inst.token }, g.numero, `Oi, ${g.nome}!${texto ? ` ${texto}` : ""}\n\n${link}`);
        enviados.push(g.nome);
      } catch (e) {
        erros.push(`${g.nome}: ${(e as Error).message.slice(0, 160)}`);
      }
    }
    return NextResponse.json({ enviados, erros });
  });
