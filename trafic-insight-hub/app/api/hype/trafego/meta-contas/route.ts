import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { getAdAccounts } from "@/lib/meta/insights";
import { tokenMetaHype } from "@/lib/hype/trafego";

// Etapa 375: contas de anúncio do Meta que o token do Hub enxerga (pra adicionar no painel da HYPE).
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const token = await tokenMetaHype(db, userId);
    const contas = await getAdAccounts(token);
    return NextResponse.json({ contas: contas.map((a) => ({ id: a.account_id, nome: a.name })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) });
  } catch (e) {
    return hypeError(e);
  }
}
