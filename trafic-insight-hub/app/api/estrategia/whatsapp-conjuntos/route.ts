import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { metaGetAll } from "@/lib/meta/client";
import { sameWhatsapp } from "@/lib/estrategia/auditorias/checks";
import { isJobCampaign } from "@/lib/meta/shared";

// Dez/2026: Configurações → Automações → "WhatsApp dos conjuntos". Lista o WhatsApp de cada conjunto ativo de UMA conta
// (inclui os que estão com anúncio em revisão ou programados pra começar) e compara com o(s) número(s) da ficha.
export const maxDuration = 60;

type Row = {
  id: string;
  name?: string;
  effective_status?: string;
  start_time?: string;
  destination_type?: string;
  promoted_object?: { whatsapp_phone_number?: string };
  campaign?: { name?: string; effective_status?: string };
  ads?: { data?: Array<{ id: string }> };
};

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    const b = (await request.json().catch(() => ({}))) as { accountId?: string };
    const id = String(b.accountId ?? "").replace(/^act_/, "").trim();
    if (!/^\d+$/.test(id) || !canSee(ctx, id)) throw new Error("Escolha uma conta da carteira.");
    const token = await ctx.token();

    const { data: bind } = await ctx.db.from("account_bindings").select("*").eq("user_id", ctx.ownerId).eq("ad_account_id", id).maybeSingle();
    const ficha = [bind?.whatsapp_contact, bind?.whatsapp_contact_2].map((x) => String(x ?? "").trim()).filter(Boolean);

    const rows = await metaGetAll<Row>(token, `/act_${id}/adsets`, {
      fields:
        "id,name,effective_status,start_time,destination_type,promoted_object,campaign{name,effective_status},ads.effective_status(['ACTIVE','PENDING_REVIEW','IN_PROCESS','PREAPPROVED']).limit(1){id}",
      effective_status: JSON.stringify(["ACTIVE", "IN_PROCESS"]),
      limit: "200",
    }, 5);

    const conjuntos = rows
      .filter((r) => (r.ads?.data?.length ?? 0) > 0 && String(r.campaign?.effective_status ?? "ACTIVE").toUpperCase() !== "PAUSED")
      .map((r) => {
        const numero = r.promoted_object?.whatsapp_phone_number ?? null;
        const vaga = isJobCampaign(r.campaign?.name) || isJobCampaign(r.name);
        const situacao: "igual" | "diferente" | "sem_numero" | "sem_ficha" | "vaga" = vaga
          ? "vaga"
          : !numero
            ? "sem_numero"
            : !ficha.length
              ? "sem_ficha"
              : ficha.some((f) => sameWhatsapp(numero, f))
                ? "igual"
                : "diferente";
        return {
          id: r.id,
          nome: r.name ?? r.id,
          campanha: r.campaign?.name ?? "",
          numero,
          destino: r.destination_type ?? null,
          programado: !!r.start_time && Date.parse(r.start_time) > Date.now(),
          situacao,
        };
      })
      .sort((a, b) => ["diferente", "sem_numero", "sem_ficha", "vaga", "igual"].indexOf(a.situacao) - ["diferente", "sem_numero", "sem_ficha", "vaga", "igual"].indexOf(b.situacao) || a.nome.localeCompare(b.nome, "pt-BR"));

    return NextResponse.json({ conta: bind?.client_name ?? id, ficha, conjuntos });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
