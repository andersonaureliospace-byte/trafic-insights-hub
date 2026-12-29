import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, lerMetaConfig } from "@/lib/hype/meta-api";
import { rodarPenteFino } from "@/lib/hype/meta-contas";
import { enviarPenteFino } from "@/lib/hype/pente-fino";

export const maxDuration = 60;
const SEM_SQL = "Rode o SQL 0070 (hype_meta_anderson) no Supabase primeiro.";

// Etapa 379: pente fino na hora. GET monta a mensagem; POST { texto } manda pros destinos ligados nas Configurações.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const [cred, cfg] = await Promise.all([credHype(db, userId), lerMetaConfig(db, userId)]);
    if (!cfg) throw new Error(SEM_SQL);
    return NextResponse.json({ ...(await rodarPenteFino(db, userId, cred, cfg)), ultimo: cfg.pente_fino_dia, resultado: cfg.pente_fino_resultado });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const texto = String(((await request.json()) as { texto?: string }).texto ?? "").trim();
    const cfg = await lerMetaConfig(db, userId);
    if (!cfg) throw new Error(SEM_SQL);
    if (!texto) throw new Error("Mensagem vazia.");
    return NextResponse.json(await enviarPenteFino(db, userId, cfg, texto));
  } catch (e) {
    return hypeError(e);
  }
}
