import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { createServiceClient } from "@/lib/supabase/server";
import { credHype, exigirConta, gravar, idMeta, ler } from "@/lib/hype/meta-api";
import { FEEDBACK_BUCKET } from "@/lib/feedbacks/core";

export const maxDuration = 60;

// Etapa 379: criativo novo. O navegador sobe o arquivo DIRETO pro Storage (a Vercel só aceita 4,5 MB) e daqui ele vai pra Meta:
//   POST { acao: "upload", nome, bytes }  → URL assinada
//   POST { acao: "enviar", conta, path, nome } → imagem: devolve o hash · vídeo: devolve o id (a Meta ainda processa)
//   GET  ?video=ID&path=                  → pronto? (com a capa); quando termina, apaga a cópia do Storage
const PASTA = "hype-criativos";
const LIMITE = 50 * 1024 * 1024;
const IMAGEM = /\.(jpe?g|png|gif|bmp|tiff?)$/i;
const VIDEO = /\.(mp4|mov|m4v|avi|wmv|mkv|3gp)$/i;

function meuArquivo(userId: string, path: unknown): string {
  const p = String(path ?? "");
  if (!p.startsWith(`${userId}/${PASTA}/`) || p.includes("..")) throw new Error("Arquivo inválido.");
  return p;
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as { acao?: string; nome?: string; bytes?: number; conta?: string; path?: string };
    const nome = String(b.nome ?? "");
    if (!IMAGEM.test(nome) && !VIDEO.test(nome)) throw new Error("Use imagem JPG/PNG ou vídeo MP4/MOV.");
    const storage = createServiceClient().storage.from(FEEDBACK_BUCKET);

    if (b.acao === "upload") {
      if (Number(b.bytes) > LIMITE) throw new Error(`"${nome}" passa de 50 MB, o limite do Storage. Publique no Instagram e use o post, ou reduza o vídeo.`);
      // sobras de envios que não terminaram
      const { data: velhos } = await storage.list(`${userId}/${PASTA}`, { limit: 1000 });
      const vencidos = (velhos ?? []).filter((f) => f.created_at && Date.now() - Date.parse(f.created_at) > 86_400_000).map((f) => `${userId}/${PASTA}/${f.name}`);
      if (vencidos.length) await storage.remove(vencidos);
      const path = `${userId}/${PASTA}/${Date.now()}-${crypto.randomUUID()}.${nome.split(".").pop()!.toLowerCase()}`;
      const s = await storage.createSignedUploadUrl(path);
      if (s.error) throw new Error(`Storage: ${s.error.message}`);
      return NextResponse.json({ upload_url: s.data.signedUrl, path });
    }

    const path = meuArquivo(userId, b.path);
    const conta = await exigirConta(db, userId, b.conta);
    const cred = await credHype(db, userId);
    if (IMAGEM.test(nome)) {
      const { data, error } = await storage.download(path);
      if (error) throw new Error(`Storage: ${error.message}`);
      const r = await gravar<{ images?: Record<string, { hash: string }> }>(cred, `act_${conta.conta_id}/adimages`, { bytes: Buffer.from(await data.arrayBuffer()).toString("base64"), name: nome });
      await storage.remove([path]);
      const hash = Object.values(r.images ?? {})[0]?.hash;
      if (!hash) throw new Error("A Meta não devolveu a imagem.");
      return NextResponse.json({ midia: { tipo: "imagem", hash, arquivo: nome }, pronto: true });
    }
    const r = await gravar<{ id: string }>(cred, `act_${conta.conta_id}/advideos`, { file_url: storage.getPublicUrl(path).data.publicUrl, name: nome.replace(/\.[^.]+$/, "") });
    return NextResponse.json({ midia: { tipo: "video", id: r.id, arquivo: nome }, pronto: false });
  } catch (e) {
    return hypeError(e);
  }
}

export async function GET(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const q = new URL(request.url).searchParams;
    const cred = await credHype(db, userId);
    const id = idMeta(q.get("video"));
    const path = meuArquivo(userId, q.get("path"));
    const st = (await ler<{ status?: { video_status?: string } }>(cred, id, { fields: "status" })).status?.video_status;
    if (st !== "ready" && st !== "error") return NextResponse.json({ pronto: false });
    await createServiceClient().storage.from(FEEDBACK_BUCKET).remove([path]);
    if (st === "error") throw new Error("A Meta não conseguiu processar esse vídeo.");
    const t = (await ler<{ data?: Array<{ uri?: string; is_preferred?: boolean }> }>(cred, `${id}/thumbnails`)).data ?? [];
    return NextResponse.json({ pronto: true, capa: (t.find((x) => x.is_preferred) ?? t[0])?.uri ?? null });
  } catch (e) {
    return hypeError(e);
  }
}
