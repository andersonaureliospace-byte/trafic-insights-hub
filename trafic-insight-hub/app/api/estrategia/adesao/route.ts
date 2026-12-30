import { NextResponse, after } from "next/server";
import { canSee, getHubCtx } from "@/lib/hub-context";
import { createServiceClient } from "@/lib/supabase/server";
import { chainDisparos, runDisparos } from "@/lib/estrategia/disparos";
import { conferirAdesao, dadosAdesao, enviarCampanha, enviarLembrete, salvarConta, salvarLojasProprias, type Edicao } from "@/lib/estrategia/adesao-server";
import { mesAtualSP, mesValido, somaMes, type Anexo, type Promo } from "@/lib/estrategia/adesao";

// Dez/2026: Adesão das ofertas do mês.
//   GET  ?mes=AAAA-MM-01              → campanha + contas (gestor: só as contas dele)
//   POST { acao: "salvar", ... }      → marca/edita uma conta (gestor: só as dele)
//   POST { acao: "lojas", mudancas }  → quais contas são lojas próprias (só o estrategista)
//   POST { acao: "enviar" | "lembrar" | "conferir" } → só o estrategista
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const ctx = await getHubCtx();
    const mes = new URL(request.url).searchParams.get("mes");
    if (mes && !mesValido(mes)) throw new Error("Mês inválido.");
    return NextResponse.json(await dadosAdesao(ctx.db, ctx.ownerId, mes, ctx.allowed));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

const texto = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    const b = (await request.json()) as Record<string, unknown>;
    if (!mesValido(b.mes)) throw new Error("Mês inválido.");
    const mes = b.mes;

    if (b.acao === "salvar") {
      const conta = String(b.conta ?? "");
      if (!canSee(ctx, conta)) return NextResponse.json({ error: "Essa conta não é sua." }, { status: 403 });
      const e = (b.edicao ?? {}) as Edicao;
      if (e.situacao && !["aguardando", "conferir", "respondeu"].includes(e.situacao)) throw new Error("Situação inválida.");
      await salvarConta(ctx.db, ctx.ownerId, mes, conta, e, ctx.access.gestorName ?? ctx.access.email);
      return NextResponse.json({ ok: true });
    }

    if (ctx.isGestor) return NextResponse.json({ error: "Só o estrategista envia a campanha." }, { status: 403 });

    if (b.acao === "lojas") {
      const m = b.mudancas && typeof b.mudancas === "object" ? (b.mudancas as Record<string, boolean>) : {};
      await salvarLojasProprias(ctx.db, ctx.ownerId, m);
      return NextResponse.json({ ok: true });
    }

    if (b.acao === "conferir") {
      const r = await conferirAdesao(createServiceClient(), ctx.ownerId, { avisar: false });
      return NextResponse.json({ ok: true, ...r });
    }

    const contas = (Array.isArray(b.contas) ? b.contas : []).map(String);
    const origin = new URL(request.url).origin;
    const rodar = () =>
      after(async () => {
        const r = await runDisparos(createServiceClient(), ctx.ownerId).catch(() => ({ sent: 0, pending: true }));
        if (r.pending) await chainDisparos(origin);
      });

    if (b.acao === "lembrar") {
      const r = await enviarLembrete(ctx.db, ctx.ownerId, mes, contas, texto(b.mensagem, 4000));
      rodar();
      return NextResponse.json({ ok: true, ...r });
    }

    if (b.acao === "enviar") {
      const atual = mesAtualSP();
      if (mes < atual || mes > somaMes(atual, 2)) throw new Error("Escolha o mês atual ou um dos próximos dois.");
      const promos: Promo[] = (Array.isArray(b.promos) ? (b.promos as Array<Partial<Promo>>) : [])
        .map((p) => ({ nome: texto(p.nome, 80), detalhe: texto(p.detalhe, 300) }))
        .filter((p) => p.nome)
        .slice(0, 6)
        .map((p, i) => ({ id: `p${i + 1}`, ...p }));
      const anexos: Anexo[] = (Array.isArray(b.anexos) ? (b.anexos as Array<Partial<Anexo>>) : [])
        .slice(0, 9)
        .map((a) => ({ url: String(a.url ?? ""), mime: String(a.mime ?? ""), fileName: String(a.fileName ?? ""), bytes: Number(a.bytes ?? 0) }));
      const quando = b.agendarPara ? new Date(String(b.agendarPara)) : null;
      if (quando && !(quando.getTime() > Date.now() + 60_000)) throw new Error("Escolha um horário pelo menos 1 minuto pra frente.");
      const horas = Number(b.avisarHoras ?? 24);
      const r = await enviarCampanha(ctx.db, ctx.ownerId, {
        mes,
        promos,
        mensagem: texto(b.mensagem, 4000),
        anexos,
        avisarHoras: [0, 6, 12, 24, 48, 72].includes(horas) ? horas : 24,
        contas,
        agendarPara: quando,
      });
      if (!quando) rodar();
      return NextResponse.json({ ok: true, ...r });
    }
    throw new Error("Ação desconhecida.");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
