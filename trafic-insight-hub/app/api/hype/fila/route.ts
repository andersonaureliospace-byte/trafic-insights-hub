import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";

// Etapa 371: coloca/tira empresas da fila de abordagem automática.
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const body = (await request.json()) as { ids?: string[]; acao?: "entrar" | "sair" };
    const ids = (body.ids ?? []).filter(Boolean).slice(0, 500);
    if (!ids.length) throw new Error("Nenhuma empresa escolhida.");
    const entrar = body.acao !== "sair";
    const { error } = await db
      .from("hype_empresas")
      .update(entrar ? { na_fila: true, enfileirado_em: new Date().toISOString(), falhas: 0, ultimo_erro: null } : { na_fila: false })
      .eq("user_id", userId)
      .in("id", ids)
      .eq("status", "encontrado");
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
