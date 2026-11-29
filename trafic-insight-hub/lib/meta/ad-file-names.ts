// Etapa 353: nome do arquivo da mídia de cada anúncio (o nome com que a imagem/vídeo foi enviado pra Meta).
//   imagem → hash do criativo → /act_X/adimages (campo "name" = nome original do arquivo)
//   vídeo  → id do vídeo → campo "title" (por padrão é o nome do arquivo; se alguém renomeou na biblioteca, vem o nome novo)
// Post impulsionado (sem arquivo) e criativo com várias mídias (dinâmico/Advantage+) ficam sem nome — quem chama ignora.
// Custo: 1 pedido pros criativos (até 50 anúncios), 1 pras imagens da conta e 1 pros vídeos — só quando há anúncio novo.

import { metaGet } from "./client";

interface Spec {
  image_hash?: string;
  video_id?: string;
  object_story_spec?: {
    link_data?: { image_hash?: string; child_attachments?: unknown[] };
    photo_data?: { image_hash?: string };
    video_data?: { video_id?: string };
  };
  asset_feed_spec?: { images?: Array<{ hash?: string }>; videos?: Array<{ video_id?: string }> };
}

type Media = { kind: "image"; hash: string } | { kind: "video"; id: string } | null;

function pickMedia(c: Spec | undefined): Media {
  if (!c) return null;
  const feedImgs = (c.asset_feed_spec?.images ?? []).map((i) => i.hash).filter(Boolean) as string[];
  const feedVids = (c.asset_feed_spec?.videos ?? []).map((v) => v.video_id).filter(Boolean) as string[];
  if (feedImgs.length + feedVids.length > 1) return null; // várias mídias: não existe "o" arquivo
  if (c.object_story_spec?.link_data?.child_attachments?.length) return null; // carrossel
  const video = c.video_id || c.object_story_spec?.video_data?.video_id || feedVids[0];
  if (video) return { kind: "video", id: video };
  const hash = c.image_hash || c.object_story_spec?.link_data?.image_hash || c.object_story_spec?.photo_data?.image_hash || feedImgs[0];
  return hash ? { kind: "image", hash } : null;
}

const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

// adId → nome do arquivo (só os que deu pra descobrir). Falha = mapa vazio (a auditoria segue sem o nome do arquivo).
export async function getAdFileNames(token: string, accountId: string, adIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (adIds.length === 0) return out;
  const act = accountId.startsWith("act_") ? accountId : `act_${accountId}`;
  try {
    const media = new Map<string, Media>();
    for (const ids of chunk(adIds, 50)) {
      const r = await metaGet<Record<string, { creative?: Spec }>>(token, "/", {
        ids: ids.join(","),
        fields: "creative{image_hash,video_id,object_story_spec,asset_feed_spec}",
      });
      for (const [id, row] of Object.entries(r)) media.set(id, pickMedia(row?.creative));
    }

    const hashes = [...new Set([...media.values()].flatMap((m) => (m?.kind === "image" ? [m.hash] : [])))];
    const videos = [...new Set([...media.values()].flatMap((m) => (m?.kind === "video" ? [m.id] : [])))];
    const imgName = new Map<string, string>();
    const vidName = new Map<string, string>();

    for (const hs of chunk(hashes, 50)) {
      const r = await metaGet<{ data?: Array<{ hash?: string; name?: string }> }>(token, `/${act}/adimages`, {
        hashes: JSON.stringify(hs),
        fields: "hash,name",
      }).catch(() => ({ data: [] }));
      for (const i of r.data ?? []) if (i.hash && i.name) imgName.set(i.hash, i.name);
    }
    for (const vs of chunk(videos, 50)) {
      const r = await metaGet<Record<string, { title?: string }>>(token, "/", { ids: vs.join(","), fields: "title" }).catch(
        () => ({}) as Record<string, { title?: string }>,
      );
      for (const [id, v] of Object.entries(r)) if (v?.title?.trim()) vidName.set(id, v.title.trim());
    }

    for (const [adId, m] of media) {
      const name = m?.kind === "image" ? imgName.get(m.hash) : m?.kind === "video" ? vidName.get(m.id) : undefined;
      if (name) out.set(adId, name);
    }
  } catch (e) {
    console.error("ad file names err (non-fatal)", accountId, (e as Error).message);
  }
  return out;
}
