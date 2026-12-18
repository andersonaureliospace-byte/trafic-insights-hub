import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { metaGet, metaGetAll } from "@/lib/meta/client";
import { sameWhatsapp } from "@/lib/estrategia/auditorias/checks";
import { isJobCampaign } from "@/lib/meta/shared";
import { acharPagina, numeroDaPagina } from "@/lib/meta/whatsapp-pagina";

// Dez/2026: Configurações → Automações → "WhatsApp dos conjuntos". Lista o WhatsApp de cada conjunto ativo de UMA conta
// (inclui os que estão com anúncio em revisão ou programados pra começar) e compara com o(s) número(s) da ficha.
export const maxDuration = 60;

const CRIATIVO_BASICO = "id,name,creative{id,object_story_spec,asset_feed_spec,call_to_action_type,link_url,page_welcome_message}";
const CRIATIVO_COMPLETO = "id,name,creative{id,object_story_spec,asset_feed_spec,call_to_action_type,link_url,page_welcome_message,wamo_whatsapp_identity_spec}";

// Procura em qualquer nível um campo de WhatsApp/telefone com número (ex.: whatsapp_number, whatsapp_phone_number,
// phone_number). Ignora links genéricos (api.whatsapp.com/send sem número).
function acharNumero(obj: unknown, prof = 0): string | null {
  if (!obj || typeof obj !== "object" || prof > 8) return null;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === "string" && /whatsapp.*(number|phone)|phone_number|wa_number/i.test(k) && v.replace(/\D/g, "").length >= 10) return v;
    if (typeof v === "string" && /wa\.me\/(\d{10,13})|phone=(\d{10,13})/.test(v)) return (v.match(/(\d{10,13})/) ?? [])[1] ?? null;
  }
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (v && typeof v === "object") {
      const n = acharNumero(v, prof + 1);
      if (n) return n;
    }
  }
  return null;
}

type Row = {
  id: string;
  name?: string;
  effective_status?: string;
  start_time?: string;
  destination_type?: string;
  promoted_object?: { whatsapp_phone_number?: string; page_id?: string };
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

    // Dez/2026 (17/12): anúncio com "Destinos das mensagens" (Messenger/Instagram/WhatsApp, ex.: Itaperuna) não grava o
    // número no conjunto. Aí o Hub abre o CRIATIVO do anúncio e procura o número escolhido nele (qualquer campo de
    // WhatsApp/telefone, ex.: call_to_action.value.whatsapp_number, wamo_whatsapp_identity_spec.whatsapp_phone_number).
    // Ainda sem número → o gestor deixou o padrão, então vale o WhatsApp PRINCIPAL da Página do anúncio (17/12, pedido
    // do Anderson: quando o número não é escolhido no conjunto, a Meta usa o da Página e não grava nada no conjunto).
    const vivos = rows.filter((r) => (r.ads?.data?.length ?? 0) > 0 && String(r.campaign?.effective_status ?? "ACTIVE").toUpperCase() !== "PAUSED");
    const semNum = vivos.filter((r) => !r.promoted_object?.whatsapp_phone_number);
    const doAnuncio = new Map<string, { numero: string | null; raiox: unknown; pagina: string | null }>();
    await Promise.all(
      semNum.slice(0, 40).map(async (r) => {
        const adId = r.ads?.data?.[0]?.id;
        if (!adId) return;
        let ad: Record<string, unknown> | null = null;
        for (const campos of [CRIATIVO_COMPLETO, CRIATIVO_BASICO]) {
          try {
            ad = await metaGet<Record<string, unknown>>(token, `/${adId}`, { fields: campos });
            break;
          } catch {
            /* campo não liberado nessa conta: tenta sem ele */
          }
        }
        doAnuncio.set(r.id, { numero: ad ? acharNumero(ad) : null, raiox: ad, pagina: r.promoted_object?.page_id ?? (ad ? acharPagina(ad) : null) });
      }),
    );

    const paginas = new Map<string, { numero: string | null; erro?: string }>();
    const idsPagina = [...new Set([...doAnuncio.values()].filter((a) => !a.numero && a.pagina).map((a) => a.pagina as string))];
    await Promise.all(idsPagina.map(async (pid) => paginas.set(pid, await numeroDaPagina(token, pid))));

    const conjuntos = vivos
      .map((r) => {
        const doConjunto = r.promoted_object?.whatsapp_phone_number ?? null;
        const anuncio = doConjunto ? null : doAnuncio.get(r.id);
        const pag = !doConjunto && !anuncio?.numero && anuncio?.pagina ? paginas.get(anuncio.pagina) : undefined;
        const numero = doConjunto ?? anuncio?.numero ?? pag?.numero ?? null;
        const origem: "conjunto" | "anuncio" | "pagina" | null = doConjunto ? "conjunto" : anuncio?.numero ? "anuncio" : pag?.numero ? "pagina" : null;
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
          origem,
          raiox: !numero ? (anuncio ? { pagina: anuncio.pagina, erroPagina: pag?.erro ?? null, anuncio: anuncio.raiox } : { promoted_object: r.promoted_object ?? null, destination_type: r.destination_type ?? null }) : undefined,
          situacao,
        };
      })
      .sort((a, b) => ["diferente", "sem_numero", "sem_ficha", "vaga", "igual"].indexOf(a.situacao) - ["diferente", "sem_numero", "sem_ficha", "vaga", "igual"].indexOf(b.situacao) || a.nome.localeCompare(b.nome, "pt-BR"));

    return NextResponse.json({ conta: bind?.client_name ?? id, ficha, conjuntos });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
