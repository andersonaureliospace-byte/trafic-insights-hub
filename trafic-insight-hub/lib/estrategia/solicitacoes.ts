// Etapa 377: Solicitações dos clientes (arte / vídeo / copy) e Lembretes — tipos e regras dos avisos do sino.
// Os avisos são calculados na hora (no navegador), sem automação: abriu o Hub, o sino mostra o que venceu.

export type TipoSolicitacao = "arte" | "video" | "copy";
export type EtapaSolicitacao = "pendente" | "aguardando" | "enviado";

export const TIPOS: Array<{ id: TipoSolicitacao; label: string; emoji: string }> = [
  { id: "arte", label: "Solicitação de arte", emoji: "🎨" },
  { id: "video", label: "Solicitação de vídeo", emoji: "🎬" },
  { id: "copy", label: "Solicitação de copy", emoji: "✍️" },
];
export const TIPO_BY_ID = Object.fromEntries(TIPOS.map((t) => [t.id, t])) as Record<TipoSolicitacao, (typeof TIPOS)[number]>;

export const ETAPAS: Array<{ id: EtapaSolicitacao; label: string; emoji: string }> = [
  { id: "pendente", label: "Pendente", emoji: "🔴" },
  { id: "aguardando", label: "Aguardando", emoji: "🟡" },
  { id: "enviado", label: "Enviado", emoji: "✅" },
];
export const ETAPA_BY_ID = Object.fromEntries(ETAPAS.map((e) => [e.id, e])) as Record<EtapaSolicitacao, (typeof ETAPAS)[number]>;
export const proximaEtapa = (e: EtapaSolicitacao): EtapaSolicitacao | null => (e === "pendente" ? "aguardando" : e === "aguardando" ? "enviado" : null);

export interface Solicitacao {
  id: string;
  ad_account_id: string | null;
  client_name: string;
  tipo: TipoSolicitacao;
  etapa: EtapaSolicitacao;
  etapa_at: string;
  created_at: string;
  contexto?: string | null; // Dez/2026: mensagem do grupo que originou (frase "Vou solicitar ao designer")
  solicitado_por?: string | null;
}

export interface Lembrete {
  id: string;
  ad_account_id: string | null;
  client_name: string;
  observacao: string;
  data_prevista: string; // AAAA-MM-DD
  concluido: boolean;
  created_at: string;
}

// Prazos dos avisos
export const PENDENTE_AVISO_MS = 24 * 3600_000; // 24 horas em Pendente
export const AGUARDANDO_AVISO_MS = 3 * 86_400_000; // 3 dias em Aguardando

export interface Aviso {
  key: string;
  kind: "solicitacao" | "lembrete";
  titulo: string;
  detalhe: string;
  href: string;
}

export function hojeSP(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function atrasada(s: Solicitacao, now = Date.now()): boolean {
  const t = now - new Date(s.etapa_at).getTime();
  return (s.etapa === "pendente" && t >= PENDENTE_AVISO_MS) || (s.etapa === "aguardando" && t >= AGUARDANDO_AVISO_MS);
}

export function lembreteVencido(l: Lembrete, hoje = hojeSP()): boolean {
  return !l.concluido && l.data_prevista <= hoje;
}

export function fmtTempo(ms: number): string {
  const h = Math.floor(ms / 3600_000);
  if (h < 24) return `${Math.max(1, h)}h`;
  const d = Math.floor(h / 24);
  return `${d} dia${d > 1 ? "s" : ""}`;
}

export const fmtData = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
export const fmtDataHora = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function avisosDe(sols: Solicitacao[], lems: Lembrete[], now = new Date()): Aviso[] {
  const out: Aviso[] = [];
  const ms = now.getTime();
  for (const s of sols) {
    if (!atrasada(s, ms)) continue;
    const t = TIPO_BY_ID[s.tipo];
    out.push({
      key: `s:${s.id}:${s.etapa}`,
      kind: "solicitacao",
      titulo: `${t?.emoji ?? "📌"} ${s.client_name} — ${t?.label ?? s.tipo}`,
      detalhe: `${s.etapa === "pendente" ? "Pendente" : "Aguardando"} há ${fmtTempo(ms - new Date(s.etapa_at).getTime())}`,
      href: "/estrategia/solicitacoes",
    });
  }
  const hoje = hojeSP(now);
  for (const l of lems) {
    if (!lembreteVencido(l, hoje)) continue;
    out.push({
      key: `l:${l.id}`,
      kind: "lembrete",
      titulo: `⏰ ${l.client_name}`,
      detalhe: `${l.observacao.slice(0, 90)}${l.observacao.length > 90 ? "…" : ""} · ${l.data_prevista === hoje ? "hoje" : `desde ${fmtData(l.data_prevista)}`}`,
      href: "/estrategia/lembretes",
    });
  }
  return out;
}
