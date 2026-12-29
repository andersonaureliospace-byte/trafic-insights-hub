import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta } from "@/lib/hype/meta-api";
import { auditar, lerExtra } from "@/lib/hype/meta-contas";

export const maxDuration = 60;

// Etapa 379: auditoria de uma conta (só leitura).
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const conta = await exigirConta(db, userId, new URL(request.url).searchParams.get("conta"));
    const [cred, extra] = await Promise.all([credHype(db, userId), lerExtra(db, userId, conta.conta_id)]);
    return NextResponse.json({ ...(await auditar(cred, conta.conta_id, Number(extra.limite_custo) || 30)), limite: Number(extra.limite_custo) || 30 });
  } catch (e) {
    return hypeError(e);
  }
}
