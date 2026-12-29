import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { credHype, exigirConta, registrarAcao } from "@/lib/hype/meta-api";
import { prepararPlano, type Criados, type Plano } from "@/lib/hype/meta-gestor";

export const maxDuration = 60;

// Etapa 379: criar campanha/conjunto/anúncio. Sem `aplicar`, monta o resumo e pergunta pra Meta se aceita (nada é criado).
export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { conta?: string; plano?: Plano; aplicar?: boolean };
    const conta = await exigirConta(db, userId, b.conta);
    if (!b.plano || typeof b.plano !== "object") throw new Error("Plano vazio.");
    const p = await prepararPlano(await credHype(db, userId), conta.conta_id, b.plano);
    if (b.aplicar !== true) return NextResponse.json({ linhas: p.linhas, avisos: p.avisos, validado: await p.validar() });

    const criados: Criados = { campanha: null, conjuntos: [], anuncios: [] };
    let erro: string | null = null;
    try {
      await p.aplicar(criados);
    } catch (e) {
      erro = (e as Error).message;
    }
    const algo = criados.conjuntos.length + criados.anuncios.length > 0 || (!!b.plano.campanha && !!criados.campanha);
    if (algo)
      await registrarAcao(db, userId, {
        conta_id: conta.conta_id,
        acao: "criar",
        objeto_id: criados.campanha ?? "",
        resumo: `${erro ? "Criação parcial" : "Criado"}: ${criados.conjuntos.length} conjunto(s) e ${criados.anuncios.length} anúncio(s)`,
        detalhes: { criados, plano: b.plano, erro },
      });
    return NextResponse.json({ ok: !erro, erro_meta: erro, parcial: !!erro && algo, criados });
  } catch (e) {
    return hypeError(e);
  }
}
