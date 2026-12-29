import { api } from "@/components/hype/meta/base";
import type { Midia } from "@/lib/hype/meta-gestor";

// Sobe um arquivo pra biblioteca da conta na Meta (passando pelo Storage) e espera o vídeo ficar pronto.
export async function enviarArquivo(conta: string, file: File, onEstado: (t: string) => void, vivo: () => boolean = () => true): Promise<Midia> {
  onEstado("Enviando…");
  const u = await api<{ upload_url: string; path: string }>("/api/hype/meta/midia", { acao: "upload", nome: file.name, bytes: file.size });
  const r = await fetch(u.upload_url, { method: "PUT", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
  if (!r.ok) throw new Error(`Não consegui subir ${file.name} (${r.status}).`);
  onEstado("Mandando pra Meta…");
  const d = await api<{ midia: Midia; pronto: boolean }>("/api/hype/meta/midia", { acao: "enviar", conta, path: u.path, nome: file.name });
  const ate = Date.now() + 10 * 60_000;
  while (!d.pronto) {
    onEstado("A Meta está processando o vídeo…");
    await new Promise((ok) => setTimeout(ok, 5000));
    if (!vivo()) throw new Error("Envio cancelado.");
    if (Date.now() > ate) throw new Error(`${file.name} demorou demais pra processar. Tente de novo mais tarde.`);
    const s = await api<{ pronto: boolean; capa?: string | null }>(`/api/hype/meta/midia?video=${d.midia.id}&path=${encodeURIComponent(u.path)}`);
    if (s.pronto) {
      if (s.capa) d.midia.capa = s.capa;
      break;
    }
  }
  return d.midia;
}
