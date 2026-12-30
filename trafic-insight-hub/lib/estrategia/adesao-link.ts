// Dez/2026: link externo da Adesão. UM link só, sem login: abre com todas as contas da carteira, a pessoa escolhe o nome
// dela e marca as contas. Sempre mostra a campanha mais nova, então serve pros próximos meses; dá pra trocar se vazar.
// Guardado em user_ui_prefs: chave "adesao_link:<token>", valor { criadoEm }.
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dadosAdesao, salvarConta } from "./adesao-server";
import type { Escolha, Exame, Promo } from "./adesao";

const PREFIX = "adesao_link:";
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

export interface ContaLink {
  id: string;
  nome: string;
  responsavel: string;
  propria: boolean;
  automatica: boolean;
  situacao: "aguardando" | "conferir" | "respondeu";
  escolhas: Record<string, Escolha>;
  outras: string;
  prazos: string;
  observacao: string;
  exame: Exame | null;
}
export interface DadosLink {
  mes: string;
  promos: Promo[]; // vazio = ainda não tem campanha
  contas: ContaLink[];
}

// O link da carteira; cria na primeira vez.
export async function linkDaCarteira(db: SupabaseClient, ownerId: string): Promise<string> {
  const { data, error } = await db.from("user_ui_prefs").select("pref_key").eq("user_id", ownerId).like("pref_key", `${PREFIX}%`).order("pref_key").limit(1);
  if (error) throw new Error(error.message);
  if (data?.[0]) return String(data[0].pref_key).slice(PREFIX.length);
  const token = randomBytes(24).toString("base64url");
  const { error: e2 } = await db.from("user_ui_prefs").insert({ user_id: ownerId, pref_key: `${PREFIX}${token}`, pref_value: { criadoEm: new Date().toISOString() } });
  if (e2) throw new Error(e2.message);
  return token;
}

// O link antigo para de abrir.
export async function trocarLink(db: SupabaseClient, ownerId: string): Promise<string> {
  const { error } = await db.from("user_ui_prefs").delete().eq("user_id", ownerId).like("pref_key", `${PREFIX}%`);
  if (error) throw new Error(error.message);
  return linkDaCarteira(db, ownerId);
}

// Daqui pra baixo roda sem login: quem manda é o token. `db` é o do servidor.
async function donoDoLink(db: SupabaseClient, token: string): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  const { data, error } = await db.from("user_ui_prefs").select("user_id").eq("pref_key", `${PREFIX}${token}`).limit(1).maybeSingle();
  if (error) throw new Error("Não deu pra abrir agora. Tente de novo.");
  return (data?.user_id as string | undefined) ?? null;
}

export async function dadosDoLink(db: SupabaseClient, token: string): Promise<DadosLink | null> {
  const ownerId = await donoDoLink(db, token);
  if (!ownerId) return null;
  const d = await dadosAdesao(db, ownerId, null);
  // Só o que a página precisa: nada de grupo de WhatsApp, mensagem ou quem respondeu.
  return {
    mes: d.mes,
    promos: d.campanha?.promos ?? [],
    contas: d.contas.map(({ id, nome, responsavel, propria, adesao: a }) => ({
      id, nome, responsavel: responsavel ?? "", propria, automatica: !!a?.automatica, situacao: a?.situacao ?? "aguardando", escolhas: a?.escolhas ?? {},
      outras: a?.outras ?? "", prazos: a?.prazos ?? "", observacao: a?.observacao ?? "", exame: a?.exame ?? null,
    })),
  };
}

export async function salvarPeloLink(db: SupabaseClient, token: string, b: Record<string, unknown>): Promise<boolean> {
  const ownerId = await donoDoLink(db, token);
  if (!ownerId) return false;
  const d = await dadosAdesao(db, ownerId, null);
  if (!d.campanha) throw new Error("Ainda não tem campanha aberta.");
  if (b.mes !== d.mes) throw new Error("A campanha mudou. Atualize a página.");
  const conta = d.contas.find((c) => c.id === String(b.conta ?? ""));
  if (!conta) throw new Error("Conta não encontrada. Atualize a página.");
  const txt = (v: unknown) => (typeof v === "string" ? v.slice(0, 1000) : undefined);
  const pedidas = b.escolhas && typeof b.escolhas === "object" ? (b.escolhas as Record<string, Escolha>) : null;
  const escolhas = pedidas ? Object.fromEntries(d.campanha.promos.map((p) => [p.id, pedidas[p.id]])) : undefined;
  if (escolhas && !Object.values(escolhas).every((v) => ["sim", "adaptada", "nao"].includes(v))) throw new Error("Marque todas as promoções.");
  const ex = b.exame as Partial<Exame> | null | undefined;
  const exame = ex && typeof ex === "object" ? { tem: ex.tem === true, valor: typeof ex.valor === "number" ? ex.valor : null, texto: typeof ex.texto === "string" ? ex.texto : null } : undefined;
  // O nome é o que a pessoa escolheu na página; só vale se for um dos responsáveis.
  const quem = d.contas.find((c) => c.responsavel && c.responsavel === b.quem)?.responsavel;
  await salvarConta(db, ownerId, d.mes, conta.id, { escolhas, outras: txt(b.outras), prazos: txt(b.prazos), observacao: txt(b.observacao), exame }, quem ? `${quem}, pelo link` : "alguém pelo link");
  return true;
}
