import { NextResponse } from "next/server";
import { allowedIds, getHubCtx } from "@/lib/hub-context";
import { getCreativeCostAnalysis } from "@/lib/meta/creative-analysis";
import { addDaysYmd, todayBrt } from "@/lib/meta/daily-range";
import { metaGet } from "@/lib/meta/client";

export const maxDuration = 60;

const norm = (id: string) => String(id ?? "").replace(/^act_/, "").trim();
const batch = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

interface Creative {
  thumbnail_url?: string;
  video_id?: string;
  object_story_spec?: {
    video_data?: { video_id?: string };
    link_data?: { child_attachments?: Array<{ video_id?: string }> };
  };
  asset_feed_spec?: { videos?: Array<{ video_id?: string }> };
}

interface AdWithCreative {
  creative?: Creative;
}

async function getAccountContext(accountValue: unknown) {
  const ctx = await getHubCtx();
  const accountId = norm(String(accountValue ?? ""));
  if (!/^\d+$/.test(accountId)) throw new Error("Escolha um cliente válido.");
  if (!allowedIds(ctx, [accountId]).includes(accountId)) throw new Error("Essa conta não está disponível para o seu acesso.");

  const { data, error } = await ctx.db
    .from("account_bindings")
    .select("ad_account_id")
    .eq("user_id", ctx.ownerId)
    .in("ad_account_id", [accountId, `act_${accountId}`])
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Cliente não encontrado na carteira.");
  return { ctx, accountId };
}

function containsVideo(creative?: Creative): boolean {
  return videoAssetIds(creative).length > 0;
}

function videoAssetIds(creative?: Creative): string[] {
  if (!creative) return [];
  return [...new Set([
    creative.video_id,
    creative.object_story_spec?.video_data?.video_id,
    ...(creative.object_story_spec?.link_data?.child_attachments ?? []).map((item) => item.video_id),
    ...(creative.asset_feed_spec?.videos ?? []).map((item) => item.video_id),
  ].filter((id): id is string => !!id))];
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; ad_account_id?: unknown; ad_id?: unknown; format?: unknown };
    const { ctx, accountId } = await getAccountContext(body.ad_account_id);
    const token = await ctx.token();

    if (body.action === "preview") {
      const adId = String(body.ad_id ?? "").trim();
      if (!/^\d+$/.test(adId)) throw new Error("Anúncio não identificado.");
      const ad = await metaGet<{ account_id?: string }>(token, `/${adId}`, { fields: "account_id" });
      if (norm(ad.account_id ?? "") !== accountId) throw new Error("Esse anúncio não pertence ao cliente selecionado.");

      const formats = new Set(["MOBILE_FEED_STANDARD", "INSTAGRAM_STANDARD", "INSTAGRAM_STORY", "INSTAGRAM_REELS"]);
      const format = formats.has(String(body.format)) ? String(body.format) : "MOBILE_FEED_STANDARD";
      const preview = await metaGet<{ data?: Array<{ body?: string }> }>(token, `/${adId}/previews`, { ad_format: format });
      const html = preview.data?.[0]?.body ?? "";
      const url = /src="([^"]+)"/.exec(html)?.[1]?.replace(/&amp;/g, "&") ?? null;
      if (!url || !/^https:\/\/([a-z0-9-]+\.)*(facebook|instagram)\.com\//.test(url)) {
        throw new Error("A Meta não disponibilizou a prévia desse anúncio.");
      }
      return NextResponse.json({ url });
    }

    const today = todayBrt();
    const since = addDaysYmd(today, -7); // mesmos 7 dias + hoje exibidos nos gráficos do feedback
    const rows = await getCreativeCostAnalysis(token, accountId, { since, until: today });
    const withConversations = rows.filter((row) => (row.conversations ?? 0) > 0);
    const media = new Map<string, AdWithCreative>();

    for (const ids of batch(withConversations.map((row) => row.id), 50)) {
      const ads = await metaGet<Record<string, AdWithCreative>>(token, "/", {
        ids: ids.join(","),
        fields: "creative{thumbnail_url,video_id,object_story_spec,asset_feed_spec}",
      });
      for (const [id, ad] of Object.entries(ads)) media.set(id, ad);
    }

    const grouped = new Map<string, {
      adId: string;
      name: string;
      conversations: number;
      spend: number;
      thumbnailUrl: string | null;
      previewConversations: number;
    }>();
    for (const row of withConversations) {
      const creative = media.get(row.id)?.creative;
      const conversations = row.conversations ?? 0;
      if (!containsVideo(creative) || conversations <= 0) continue;
      const assetIds = videoAssetIds(creative);
      const key = assetIds.length === 1 ? `video:${assetIds[0]}` : `ad:${row.id}`;
      const current = grouped.get(key);
      const spend = Number.isFinite(row.spend) ? row.spend : 0;
      if (!current) {
        grouped.set(key, {
          adId: row.id,
          name: row.name,
          conversations,
          spend,
          thumbnailUrl: creative?.thumbnail_url ?? null,
          previewConversations: conversations,
        });
        continue;
      }
      current.conversations += conversations;
      current.spend += spend;
      if (conversations > current.previewConversations) {
        current.adId = row.id;
        current.name = row.name;
        current.thumbnailUrl = creative?.thumbnail_url ?? null;
        current.previewConversations = conversations;
      }
    }

    const videos = [...grouped.values()]
      .map((video) => ({
        adId: video.adId,
        name: video.name,
        conversations: video.conversations,
        costPerConversation: video.conversations > 0 ? video.spend / video.conversations : 0,
        thumbnailUrl: video.thumbnailUrl,
      }))
      .sort((a, b) => b.conversations - a.conversations || a.costPerConversation - b.costPerConversation);

    return NextResponse.json({ videos });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
