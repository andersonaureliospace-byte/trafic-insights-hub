import type { SupabaseClient } from "@supabase/supabase-js";
import { sendMedia, sendText, type WhatsappCreds } from "@/lib/whatsapp/client";
import { partesDaMensagem } from "@/lib/feedbacks/partes";

// Etapa 249: Clientes → Feedbacks (vídeos da extensão "Gravador de Tela"). Regras compartilhadas entre as rotas públicas
// (que a extensão chama) e as rotas internas (que a aba Feedbacks chama).

export const FEEDBACK_BUCKET = "feedbacks";

// Acima disso o WhatsApp entrega vídeo com dificuldade — manda como arquivo (documento), que chega sempre.
export const WHATSAPP_VIDEO_MAX_BYTES = 16 * 1024 * 1024;

export type FeedbackStatus = "enviando" | "processando" | "revisao" | "enviado";

export interface FeedbackRow {
  id: string;
  user_id: string;
  ad_account_id: string;
  client_name: string;
  titulo: string;
  status: FeedbackStatus;
  video_path: string | null;
  video_mime: string | null;
  video_bytes: number | null;
  audio_path: string | null;
  audio_mime: string | null;
  duracao_seg: number | null;
  transcricao: string | null;
  resumo: string | null;
  ai_error: string | null;
  wa_group_id: string | null;
  wa_group_name: string | null;
  sent_at: string | null;
  send_error: string | null;
  created_at: string;
  updated_at: string;
  tipo?: "video" | "print";
  prints?: Array<{ path: string; mime: string }>;
  pontos?: string | null;
}

export const FEEDBACK_COLUMNS =
  "id, user_id, ad_account_id, client_name, titulo, status, video_path, video_mime, video_bytes, audio_path, audio_mime, duracao_seg, transcricao, resumo, ai_error, wa_group_id, wa_group_name, sent_at, send_error, created_at, updated_at, tipo, prints, pontos";

const normId = (id: string) => String(id ?? "").replace(/^act_/, "");

export function publicUrl(supabase: SupabaseClient, path: string | null): string | null {
  if (!path) return null;
  return supabase.storage.from(FEEDBACK_BUCKET).getPublicUrl(path).data.publicUrl;
}

// Grupo do cliente: primeiro o grupo atribuído à conta no WhatsApp do Hub estratégico (wa_mirror_chats); se não tiver,
// o grupo antigo da ficha (account_bindings.wa_group_id, usado pelos relatórios do hub operacional).
export async function resolveClientGroup(
  supabase: SupabaseClient,
  userId: string,
  adAccountId: string,
): Promise<{ id: string; name: string } | null> {
  const id = normId(adAccountId);
  const { data: chats } = await supabase.from("wa_mirror_chats").select("chat_jid, name, ad_account_ids").eq("user_id", userId);
  for (const c of (chats ?? []) as Array<{ chat_jid: string; name: string | null; ad_account_ids: string[] | null }>) {
    if ((c.ad_account_ids ?? []).some((a) => normId(a) === id)) return { id: c.chat_jid, name: c.name || c.chat_jid };
  }
  const { data: b } = await supabase
    .from("account_bindings")
    .select("ad_account_id, wa_group_id, wa_group_name")
    .eq("user_id", userId)
    .in("ad_account_id", [id, `act_${id}`]);
  const hit = ((b ?? []) as Array<{ wa_group_id: string | null; wa_group_name: string | null }>).find((x) => x.wa_group_id);
  return hit?.wa_group_id ? { id: hit.wa_group_id, name: hit.wa_group_name || hit.wa_group_id } : null;
}

// Não gera texto automaticamente. Mantém o registro em revisão para a pessoa escrever a mensagem.
export async function processFeedback(supabase: SupabaseClient, id: string): Promise<void> {
  await supabase
    .from("client_feedbacks")
    .update({ status: "revisao", ai_error: null, updated_at: new Date().toISOString() })
    .eq("id", id);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Envia o vídeo no grupo e, logo depois, o resumo numa mensagem separada (pedido do usuário).
export async function sendFeedback(supabase: SupabaseClient, creds: WhatsappCreds, row: FeedbackRow): Promise<void> {
  if (!row.wa_group_id) throw new Error("Escolha o grupo de WhatsApp antes de enviar.");
  // Etapa 271: feedback por print → os prints (em ordem) e, logo depois, a mensagem.
  if (row.tipo === "print") {
    // Dez/2026: o texto vai picado em 2 ou 3 mensagens (partes.ts). A primeira parte vai de legenda no último print; se
    // passar do que cabe numa legenda (o WhatsApp corta ~1.000 caracteres), vai logo depois dele.
    const grupo = row.wa_group_id;
    const prints = row.prints ?? [];
    const partes = partesDaMensagem(row.resumo);
    if (!prints.length && !partes.length) throw new Error("Esse feedback não tem print nem texto.");
    const legenda = prints.length && partes[0] && partes[0].length <= 1000 ? partes.shift() : undefined;
    const passos = [
      ...prints.map((p, i) => () => sendMedia(creds, grupo, { url: publicUrl(supabase, p.path) as string, type: "image", caption: i === prints.length - 1 ? (legenda ?? "") : "" })),
      ...partes.map((t) => () => sendText(creds, grupo, t)),
    ];
    for (let i = 0; i < passos.length; i++) {
      if (i > 0) await sleep(i < prints.length ? 1200 : 2500); // respiro entre as mensagens, pra chegarem na ordem
      try {
        await passos[i]();
      } catch (e) {
        if (i === 0) throw e;
        throw new Error(`Saiu só uma parte no grupo (${i} de ${passos.length}). Confira a conversa antes de reenviar. ${(e as Error).message}`);
      }
    }
    return;
  }
  if (!row.video_path) throw new Error("O vídeo não chegou no Hub — grave de novo.");
  const url = publicUrl(supabase, row.video_path) as string;
  const isMp4 = (row.video_mime || "").includes("mp4");
  const asVideo = isMp4 && (row.video_bytes ?? 0) <= WHATSAPP_VIDEO_MAX_BYTES;
  const ext = isMp4 ? "mp4" : "webm";
  const titulo = row.titulo.trim() || "Feedback";
  await sendMedia(creds, row.wa_group_id, {
    url,
    type: asVideo ? "video" : "document",
    caption: `🎥 *${titulo}*`,
    fileName: `${titulo}.${ext}`,
  });
  const resumo = (row.resumo ?? "").trim();
  if (resumo) {
    await sleep(1500); // garante que o resumo chega depois do vídeo
    await sendText(creds, row.wa_group_id, resumo);
  }
}

// ---------- Etapa 251: início e conclusão de uma gravação (usado pelo botão "Gravar" do Hub e pela extensão) ----------

const UPLOAD_LIMIT = 50 * 1024 * 1024; // limite por arquivo do Supabase gratuito
const extOf = (mime: string, audio: boolean) => (mime.includes("mp4") ? (audio ? "m4a" : "mp4") : "webm");

export interface StartFeedbackInput {
  ad_account_id: string;
  titulo?: string;
  duracao_seg?: number | null;
  video_mime?: string;
  video_bytes?: number;
  audio_mime?: string | null;
}

// Cria o feedback e devolve URLs assinadas pra subir o vídeo e o áudio DIRETO pro Storage (não passa pela Vercel, que só
// aceita 4,5 MB por requisição). Precisa do cliente com service role (assina o upload sem política de escrita no bucket).
export async function startFeedback(service: SupabaseClient, userId: string, input: StartFeedbackInput) {
  const adAccountId = String(input.ad_account_id ?? "").replace(/^act_/, "").trim();
  const videoMime = String(input.video_mime ?? "video/mp4").split(";")[0];
  const audioMime = input.audio_mime ? String(input.audio_mime).split(";")[0] : null;
  const videoBytes = Number(input.video_bytes ?? 0);
  if (!adAccountId) throw new Error("Escolha o cliente.");
  if (videoBytes > UPLOAD_LIMIT) {
    throw new Error(`O vídeo tem ${(videoBytes / 1048576).toFixed(0)} MB e o limite é 50 MB. Grave na qualidade "WhatsApp" ou em partes menores.`);
  }

  const { data: b } = await service
    .from("account_bindings")
    .select("client_name")
    .eq("user_id", userId)
    .in("ad_account_id", [adAccountId, `act_${adAccountId}`])
    .limit(1);
  const clientName = ((b?.[0]?.client_name as string | undefined) ?? "").trim() || adAccountId;
  const group = await resolveClientGroup(service, userId, adAccountId);

  const id = crypto.randomUUID();
  const videoPath = `${userId}/${id}/video.${extOf(videoMime, false)}`;
  const audioPath = audioMime ? `${userId}/${id}/audio.${extOf(audioMime, true)}` : null;

  const { error: insErr } = await service.from("client_feedbacks").insert({
    id,
    user_id: userId,
    ad_account_id: adAccountId,
    client_name: clientName,
    titulo: String(input.titulo ?? "").trim().slice(0, 200),
    status: "enviando",
    video_path: videoPath,
    video_mime: videoMime,
    video_bytes: videoBytes || null,
    audio_path: audioPath,
    audio_mime: audioMime,
    duracao_seg: input.duracao_seg != null ? Math.round(Number(input.duracao_seg)) : null,
    wa_group_id: group?.id ?? null,
    wa_group_name: group?.name ?? null,
  });
  if (insErr) {
    if (/client_feedbacks/.test(insErr.message)) throw new Error("Rode o SQL supabase/migrations/0043_client_feedbacks.sql no Supabase.");
    throw insErr;
  }

  const storage = service.storage.from(FEEDBACK_BUCKET);
  const v = await storage.createSignedUploadUrl(videoPath);
  if (v.error) throw new Error(`Storage: ${v.error.message}`);
  const a = audioPath ? await storage.createSignedUploadUrl(audioPath) : null;
  if (a?.error) throw new Error(`Storage: ${a.error.message}`);

  return {
    id,
    cliente: clientName,
    grupo: group?.name ?? null,
    video_upload_url: v.data.signedUrl,
    audio_upload_url: a?.data?.signedUrl ?? null,
    // chave pública (anon) do Supabase — a mesma que já vai no navegador; o gateway do Storage pede ela no upload
    apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null,
  };
}

// Os arquivos já subiram: marca "processando". A rota chama processFeedback em segundo plano (after) logo depois.
export async function concludeFeedback(service: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await service.from("client_feedbacks").select("id").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Feedback não encontrado.");
  await service.from("client_feedbacks").update({ status: "processando", updated_at: new Date().toISOString() }).eq("id", id);
}
