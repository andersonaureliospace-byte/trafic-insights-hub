import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { getAdAccounts } from "@/lib/meta/insights";
import { tokenMetaHype } from "@/lib/hype/trafego";
import { credHypeOuNull } from "@/lib/hype/meta-api";
import { contasDoToken } from "@/lib/hype/meta-contas";

// Etapa 375: contas de anúncio do Meta que o token do Hub enxerga (pra adicionar no painel da HYPE).
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    // Etapa 379: com o token próprio da HYPE, lista só o que ele enxerga
    const cred = await credHypeOuNull(db, userId);
    if (cred) {
      const cs = await contasDoToken(cred);
      return NextResponse.json({ proprio: true, contas: cs.map((a) => ({ id: a.account_id, nome: (a.name ?? a.account_id).trim() })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) });
    }
    const token = await tokenMetaHype(db, userId);
    const contas = await getAdAccounts(token);
    return NextResponse.json({ proprio: false, contas: contas.map((a) => ({ id: a.account_id, nome: a.name })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) });
  } catch (e) {
    return hypeError(e);
  }
}
