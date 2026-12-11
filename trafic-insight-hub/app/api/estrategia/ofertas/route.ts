import { NextResponse } from "next/server";
import { getHubCtx, canSee } from "@/lib/hub-context";
import { namingAccounts } from "@/lib/naming/scan";
import { metaGetAll } from "@/lib/meta/client";
import { ACTIVE_ISH_STATUSES } from "@/lib/meta/insights";
import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { adsManagerEntityUrl } from "@/lib/meta/ads-manager-link";
import { EXCLUDED_OBJECTIVES, isJobCampaign, isMessagingConversationType, isNonLeadResultType, isVaga, leadResultOf } from "@/lib/meta/shared";
import { offerKindOf } from "@/lib/offers/rule";

export const maxDuration = 60;

type MetaAdset = {
  id: string;
  name?: string;
  end_time?: string;
  campaign?: { name?: string; stop_time?: string };
};

type MetaInsight = {
  adset_id?: string;
  adset_name?: string;
  campaign_name?: string;
  objective?: string;
  spend?: string;
  results?: Array<{ indicator?: string; values?: Array<{ value?: string }> }>;
  actions?: Array<{ action_type?: string; value?: string }>;
};

type OfferKind = "geral" | "promo" | "exame";
type OfferBreakdown = Record<OfferKind, { spend: number; conversations: number; cpa: number | null; percentage: number | null }>;
type AccountMetrics = {
  spend: number;
  conversations: number;
  cpa: number | null;
  offers: OfferBreakdown;
};
const OFFER_KINDS: OfferKind[] = ["geral", "promo", "exame"];
const CONCURRENCY = 2;

function ended(value?: string): boolean {
  if (!value || value === "0") return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms <= Date.now();
}

function emptyMetric() {
  return { spend: 0, conversations: 0 };
}

async function scanAccount(token: string, account: { ad_account_id: string; client_name: string }, since: string, until: string) {
  const id = account.ad_account_id.replace(/^act_/, "");
  const act = `act_${id}`;
  const activeFilter = JSON.stringify([{ field: "adset.effective_status", operator: "IN", value: ACTIVE_ISH_STATUSES }]);

  const [adsets, activeAds] = await Promise.all([
    metaGetAll<MetaAdset>(token, `/${act}/adsets`, {
      fields: "id,name,end_time,campaign{name,stop_time}",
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
    !isJobCampaign(adset.campaign?.name) &&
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
    }));

  let accountMetrics: AccountMetrics | null = null;
  let metricsError: string | null = null;
  try {
    const rows = await metaGetAll<MetaInsight>(token, `/${act}/insights`, {
      fields: "adset_id,adset_name,campaign_name,objective,spend,results,actions",
      level: "adset",
      time_range: JSON.stringify({ since, until }),
      use_unified_attribution_setting: "true",
      limit: "500",
    });

    let spend = 0;
    let conversations = 0;
    const offers = Object.fromEntries(OFFER_KINDS.map((kind) => [kind, emptyMetric()])) as Record<OfferKind, ReturnType<typeof emptyMetric>>;
    for (const row of rows) {
      const campaignName = row.campaign_name ?? "";
      if (isJobCampaign(campaignName)) continue;

      const rowSpend = Number(row.spend) || 0;
      spend += rowSpend;
      const kind = offerKindOf(row.adset_name ?? "");
      const offerMetric = kind && OFFER_KINDS.includes(kind as OfferKind) ? offers[kind as OfferKind] : null;
      if (offerMetric) offerMetric.spend += rowSpend;

      const result = leadResultOf(row.results, row.actions);
      const messaging = isMessagingConversationType(result.type);
      const validForCpa = (messaging || (!isVaga(campaignName) && !(row.objective && EXCLUDED_OBJECTIVES.has(row.objective)) && !isNonLeadResultType(result.type)));
      if (!validForCpa) continue;

      const rowConversations = Math.max(0, result.value ?? 0);
      conversations += rowConversations;
      if (offerMetric) offerMetric.conversations += rowConversations;
    }

    accountMetrics = {
      spend,
      conversations,
      cpa: spend > 0 && conversations > 0 ? spend / conversations : null,
      offers: Object.fromEntries(OFFER_KINDS.map((kind) => {
        const metric = offers[kind];
        return [kind, {
          ...metric,
          cpa: metric.conversations > 0 ? metric.spend / metric.conversations : null,
          percentage: conversations > 0 ? metric.conversations / conversations : null,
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
    offers: accountMetrics?.offers ?? null,
    pending,
    metricsError,
  };
}

export async function POST() {
  try {
    const ctx = await getHubCtx();
    if (ctx.isGestor) return NextResponse.json({ error: "Esta tela é exclusiva do estrategista." }, { status: 403 });

    const [token, accounts] = await Promise.all([
      ctx.token(),
      namingAccounts(ctx.db as never, ctx.ownerId),
    ]);
    const visible = accounts.filter((account) => canSee(ctx, account.ad_account_id));
    const today = todayBrt();
    const since = addDaysYmd(today, -7);

    const scanned: Array<Awaited<ReturnType<typeof scanAccount>>> = [];
    const failed: Array<{ id: string; name: string; error: string }> = [];
    let next = 0;
    const worker = async () => {
      while (next < visible.length) {
        const account = visible[next++];
        try {
          scanned.push(await scanAccount(token, account, since, today));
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
    return NextResponse.json({
      range: { since, until: today },
      scannedAt: new Date().toISOString(),
      accounts: scanned,
      failed,
    });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
