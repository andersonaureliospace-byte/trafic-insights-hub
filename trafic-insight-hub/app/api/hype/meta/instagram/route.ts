import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, idMeta } from "@/lib/hype/meta-api";
import { perfis, retrato } from "@/lib/hype/meta-relatorio";

export const maxDuration = 60;
const CAMPOS = "id, ig_id, usuario, seguidores, seguindo, posts, periodo_dias, alcance, visitas_perfil, contas_engajadas, interacoes, nota, created_at";

// Etapa 379: Instagram — GET ?ig= histórico de retratos; POST tira um retrato agora (a Meta só informa seguidores do momento).
export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const ig = idMeta(new URL(request.url).searchParams.get("ig"));
    const { data, error } = await db.from("hype_ig_historico").select(CAMPOS).eq("user_id", userId).eq("ig_id", ig).order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return NextResponse.json({ retratos: data ?? [] });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { ig?: string; nota?: string };
    const cred = await credHype(db, userId);
    const p = (await perfis(cred)).find((x) => x.ig_id === idMeta(b.ig));
    if (!p) throw new Error("Esse Instagram não está acessível pelo token da HYPE.");
    const { error } = await db.from("hype_ig_historico").insert({ user_id: userId, nota: String(b.nota ?? "").trim().slice(0, 200), ...(await retrato(cred, p)) });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
