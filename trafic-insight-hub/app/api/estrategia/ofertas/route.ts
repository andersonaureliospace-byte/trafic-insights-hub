import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { namingAccounts } from "@/lib/naming/scan";
import { metaGetAll } from "@/lib/meta/client";
import { ACTIVE_ISH_STATUSES } from "@/lib/meta/insights";
import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { adsManagerEntityUrl } from "@/lib/meta/ads-manager-link";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isMessagingConversationType, isNonLeadResultType, isVaga, leadResultOf } from "@/lib/meta/shared";
import { offerKindOf, suggestOfferKind, suggestedOfferName } from "@/lib/offers/rule";
import { mergeOfertasSnapshot, readOfertasSnapshot, writeOfertasSnapshot } from "@/lib/offers/page-snapshot";

export const maxDuration = 60;

type MetaAdset = {
  id: string;
  name?: string;
  end_time?: string;
  start_time?: string;
  campaign?: { name?: string; stop_time?: string; objective?: string; start_time?: string };
};

type MetaInsight = {
  adset_id?: string;
  adset_name?: string;
  date_start?: string;
  campaign_name?: string;
  objective?: string;
  spend?: string;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  actions?: Array<{ action_type?: string; value?: string }>;
};

type OfferKind = "geral" | "promo" | "exame" | "inauguracao";
type OfferBreakdown = Record<OfferKind, { spend: number; conversations: number; cpa: number | null; todaySpend: number; investmentPercentage: number | null }>;
type AccountMetrics = {
  spend: number;
  conversations: number;
  cpa: number | null;
  todaySpend: number;
  offers: OfferBreakdown;
};
const OFFER_KINDS: OfferKind[] = ["geral", "promo", "exame", "inauguracao"];
const CONCURRENCY = 2;

// Dez/2026: fora das ofertas (não entra em nada desta tela: nem nomenclatura, nem CPA, nem % do investimento):
//   • [VAGA] no nome do conjunto ou da campanha — sempre;
//   • seguidores / [TRÁFEGO] no nome, ou campanha de tráfego, alcance, reconhecimento, vídeo, engajamento no post…
//     SÓ quando o conjunto NÃO começa com GERAL/PROMO/EXAME/INAUGURACAO. Conjunto com o tipo no nome é oferta, mesmo
//     numa campanha de Tráfego (ex.: IVS Rio Branco 01 roda tudo em Tráfego pro WhatsApp).
function foraDasOfertas(adsetName?: string, campaignName?: string, objective?: string): boolean {
  if (isJobCampaign(adsetName) || isJobCampaign(campaignName)) return true;
  if (offerKindOf(adsetName ?? "")) return false;
  return isVaga(adsetName) || isVaga(campaignName) || (!!objective && EXCLUDED_OBJECTIVES.has(objective));
}

function ended(value?: string): boolean {
  if (!value || value === "0") return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms <= Date.now();
}

function emptyMetric() {
  return { spend: 0, conversations: 0 };
}

async function scanAccount(
  token: string,
  account: { ad_account_id: string; client_name: string },
  sinceCpa: string,
  today: string,
  examExpected: boolean,
) {
  const id = account.ad_account_id.replace(/^act_/, "");
  const act = `act_${id}`;
  const activeFilter = JSON.stringify([{ field: "adset.effective_status", operator: "IN", value: ACTIVE_ISH_STATUSES }]);

  const [adsets, activeAds] = await Promise.all([
    metaGetAll<MetaAdset>(token, `/${act}/adsets`, {
      fields: "id,name,end_time,start_time,campaign{name,stop_time,objective,start_time}",
      limit: "500",
      filtering: activeFilter,
    }),
    metaGetAll<{ adset_id?: string }>(token, `/${act}/ads`, {
      fields: "adset_id",
      limit: "500",
      filtering: JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: ACTIVE_ISH_STATUSES }]),
    }),
  ]);

  const adsetsWithLiveAds = new Set(activeAds.map((row) => row.adset_id).filter((value): value is string => !!value));
  const active = adsets.filter((adset) =>
    adsetsWithLiveAds.has(adset.id) &&
    !foraDasOfertas(adset.name, adset.campaign?.name, adset.campaign?.objective) &&
    !ended(adset.end_time) &&
    !ended(adset.campaign?.stop_time),
  );

  const pending = active
    .filter((adset) => !offerKindOf(adset.name ?? ""))
    .map((adset) => ({
      id: adset.id,
      name: adset.name?.trim() || adset.id,
      campaignName: adset.campaign?.name ?? null,
      managerUrl: adsManagerEntityUrl(id, "adset", adset.id),
      suggestedKind: suggestOfferKind(adset.name ?? ""),
      suggestedName: suggestedOfferName(adset.name ?? adset.id, suggestOfferKind(adset.name ?? "")),
    }));
  // Dez/2026: tipo pelo nome oficial (PROMO | ARMAÇÃO é PROMO, não GERAL); a sugestão só vale pra nome fora da regra.
  const kindOf = (name: string) => (offerKindOf(name) as OfferKind | null) ?? suggestOfferKind(name);
  const hasActiveExam = active.some((adset) => kindOf(adset.name ?? "") === "exame");
  // Dez/2026: quantos conjuntos ATIVOS agora (com anúncio ativo) de cada oferta — é o "ativa / inativa" da tela.
  const activeCount = Object.fromEntries(OFFER_KINDS.map((k) => [k, 0])) as Record<OfferKind, number>;
  for (const adset of active) activeCount[kindOf(adset.name ?? "")]++;
  // Dez/2026: conjunto/campanha PROGRAMADO (começa depois de agora) conta como ativo — e é marcado, pra aparecer na tela.
  const futuro = (t?: string) => !!t && Date.parse(t) > Date.now();
  const scheduledCount = Object.fromEntries(OFFER_KINDS.map((k) => [k, 0])) as Record<OfferKind, number>;
  for (const adset of active) if (futuro(adset.start_time) || futuro(adset.campaign?.start_time)) scheduledCount[kindOf(adset.name ?? "")]++;
  // Dez/2026: quanto cada oferta gastou nos últimos 15 dias — separa "desligada" (rodou nos 15 dias) de "sem anúncios há 15 dias"
  const ran15 = Object.fromEntries(OFFER_KINDS.map((k) => [k, 0])) as Record<OfferKind, number>;
  const since15 = addDaysYmd(today, -14);

  let accountMetrics: AccountMetrics | null = null;
  let metricsError: string | null = null;
  try {
    const rows = await metaGetAll<MetaInsight>(token, `/${act}/insights`, {
      fields: "adset_id,adset_name,date_start,campaign_name,objective,spend,results,actions",
      level: "adset",
      time_range: JSON.stringify({ since: since15, until: today }), // 15 dias; o CPA usa só os 3 últimos
      time_increment: "1",
      use_unified_attribution_setting: "true",
      limit: "500",
    }, 10);

    let spend = 0;
    let conversations = 0;
    let todaySpend = 0;
    const offers = Object.fromEntries(OFFER_KINDS.map((kind) => [kind, emptyMetric()])) as Record<OfferKind, ReturnType<typeof emptyMetric>>;
    const offerTodaySpend = Object.fromEntries(OFFER_KINDS.map((kind) => [kind, 0])) as Record<OfferKind, number>;
    for (const row of rows) {
      const campaignName = row.campaign_name ?? "";
      if (foraDasOfertas(row.adset_name, campaignName, row.objective)) continue;

      const rowSpend = Number(row.spend) || 0;
      const kind = kindOf(row.adset_name ?? "");
      ran15[kind] += rowSpend;
      if ((row.date_start ?? "") < sinceCpa) continue; // dias 4 a 15: só contam pro "rodou nos 15 dias"
      spend += rowSpend;
      const offerMetric = offers[kind];
      offerMetric.spend += rowSpend;
      if (row.date_start === today) {
        todaySpend += rowSpend;
        offerTodaySpend[kind] += rowSpend;
      }

      const result = leadResultOf(row.results, row.actions);
      const messaging = isMessagingConversationType(result.type);
      const validForCpa = (messaging || (!isVaga(campaignName) && !(row.objective && EXCLUDED_OBJECTIVES.has(row.objective)) && !isNonLeadResultType(result.type)));
      if (!validForCpa) continue;

      const rowConversations = Math.max(0, result.value ?? 0);
      conversations += rowConversations;
      offerMetric.conversations += rowConversations;
    }

    accountMetrics = {
      spend,
      conversations,
      cpa: spend > 0 && conversations > 0 ? spend / conversations : null,
      todaySpend,
      offers: Object.fromEntries(OFFER_KINDS.map((kind) => {
        const metric = offers[kind];
        return [kind, {
          ...metric,
          cpa: metric.conversations > 0 ? metric.spend / metric.conversations : null,
          todaySpend: offerTodaySpend[kind],
          investmentPercentage: todaySpend > 0 ? offerTodaySpend[kind] / todaySpend : null,
        }];
        })) as OfferBreakdown,
    };
  } catch (error) {
    metricsError = (error as Error).message;
  }

  return {
    id,
    name: account.client_name,
    spend: accountMetrics?.spend ?? null,
    conversations: accountMetrics?.conversations ?? null,
    cpa: accountMetrics?.cpa ?? null,
    todaySpend: accountMetrics?.todaySpend ?? null,
    offers: accountMetrics?.offers ?? null,
    pending,
    metricsError,
    hasActiveExam,
    examExpected,
    activeCount,
    scheduledCount,
    ran15: metricsError ? null : ran15,
  };
}

// Dez/2026: devolve a última leitura guardada (sem chamar a Meta). snapshot = null quando ainda não houve leitura.
export async function GET() {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Esta tela é exclusiva do estrategista." }, { status: 403 });
    const [snap, flagsResult] = await Promise.all([
      readOfertasSnapshot(ctx.db, ctx.ownerId),
      ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.ownerId).eq("pref_key", "offer_flags").maybeSingle(),
    ]);
    if (!snap) return NextResponse.json({ snapshot: null });
    // A marcação "não anuncia Exame" pode ter mudado depois da leitura: vale sempre a atual.
    const flags = (flagsResult.data?.pref_value ?? {}) as Record<string, { exame?: boolean }>;
    // Dez/2026: leitura antiga ainda pode ter [VAGA]/[TRÁFEGO] na nomenclatura — some já, sem esperar a próxima leitura.
    type P = { name?: string; campaignName?: string | null };
    snap.accounts = snap.accounts.map((a) => ({
      ...a,
      examExpected: flags[a.id]?.exame !== false,
      pending: (a.pending as P[]).filter((p) => !isVaga(p.name) && !isVaga(p.campaignName ?? undefined)) as typeof a.pending,
    }));
    return NextResponse.json({ snapshot: snap });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Esta tela é exclusiva do estrategista." }, { status: 403 });
    // Dez/2026: leitura em LOTES (a carteira toda passava dos 60 s da Vercel): { listar: true } devolve só os ids;
    // { accountIds: [...] } lê aquele lote e mescla no retrato salvo ({ reset: true } no 1º lote começa um retrato novo).
    const body = (await request.json().catch(() => ({}))) as { accountId?: unknown; accountIds?: unknown; listar?: unknown; reset?: unknown };
    const requestedAccount = typeof body.accountId === "string" ? body.accountId.replace(/^act_/, "").trim() : "";
    const lote = Array.isArray(body.accountIds) ? new Set(body.accountIds.filter((x): x is string => typeof x === "string").map((x) => x.replace(/^act_/, "").trim())) : null;

    const [token, accounts, flagsResult] = await Promise.all([
      ctx.token(),
      namingAccounts(ctx.db as never, ctx.ownerId),
      ctx.db.from("user_ui_prefs").select("pref_value").eq("user_id", ctx.ownerId).eq("pref_key", "offer_flags").maybeSingle(),
    ]);
    if (flagsResult.error) throw flagsResult.error;
    const flags = flagsResult.data?.pref_value && typeof flagsResult.data.pref_value === "object"
      ? flagsResult.data.pref_value as Record<string, { exame?: boolean }>
      : {};
    const visibleAll = accounts.filter((account) => canSee(ctx, account.ad_account_id));
    if (requestedAccount && !visibleAll.some((account) => account.ad_account_id.replace(/^act_/, "") === requestedAccount)) {
      return NextResponse.json({ error: "Essa conta não está na sua carteira ativa." }, { status: 403 });
    }
    if (body.listar) {
      return NextResponse.json({ ids: visibleAll.map((a) => a.ad_account_id.replace(/^act_/, "")) });
    }
    const visible = requestedAccount
      ? visibleAll.filter((account) => account.ad_account_id.replace(/^act_/, "") === requestedAccount)
      : lote
        ? visibleAll.filter((account) => lote.has(account.ad_account_id.replace(/^act_/, "")))
        : visibleAll;
    const today = todayBrt();
    const sinceCpa = addDaysYmd(today, -2);

    const scanned: Array<Awaited<ReturnType<typeof scanAccount>>> = [];
    const failed: Array<{ id: string; name: string; error: string }> = [];
    let next = 0;
    const worker = async () => {
      while (next < visible.length) {
        const account = visible[next++];
        try {
          scanned.push(await scanAccount(token, account, sinceCpa, today, flags[account.ad_account_id.replace(/^act_/, "")]?.exame !== false));
        } catch (error) {
          failed.push({
            id: account.ad_account_id.replace(/^act_/, ""),
            name: account.client_name,
            error: (error as Error).message,
          });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, visible.length) }, worker));

    scanned.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    failed.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const result = {
      range: { cpa: { since: sinceCpa, until: today }, investment: { since: today, until: today } },
      scannedAt: new Date().toISOString(),
      accounts: scanned,
      failed,
    };
    // Dez/2026: guarda a leitura pra tela abrir com ela da próxima vez (uma conta só = troca só ela no retrato).
    const parcial = !!requestedAccount || (!!lote && !body.reset);
    const saved = parcial ? mergeOfertasSnapshot(await readOfertasSnapshot(ctx.db, ctx.ownerId), result) : result;
    await writeOfertasSnapshot(ctx.db, ctx.ownerId, saved);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
