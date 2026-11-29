// Etapa 373: Financeiro da HYPE — cobranças pela InfinitePay (link de pagamento por mês e de ativação).
// A API não tem assinatura automática: o Hub gera o link do mês, manda no WhatsApp (número da HYPE) X dias antes,
// lembra no dia, avisa o atraso 3 dias depois e dá baixa sozinho quando o pagamento cai (webhook + payment_check).

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendText } from "@/lib/whatsapp/client";
import { waDigits } from "@/lib/hype/slug";
import { appUrl, credsDe, horarioComercial, lerConfig, type HypeConfig } from "@/lib/hype/whatsapp";
import { ATRASO_PADRAO, LEMBRETE_PADRAO } from "@/lib/hype/mensagem";

const API = "https://api.checkout.infinitepay.io";

export interface Cobranca {
  id: string;
  user_id: string;
  cliente_id: string;
  tipo: "mensalidade" | "ativacao";
  referencia: string;
  valor: number;
  vencimento: string; // AAAA-MM-DD
  status: "pendente" | "pago" | "cancelado";
  link_url: string | null;
  enviado_em: string | null;
  lembrete_em: string | null;
  atraso_em: string | null;
  pago_em: string | null;
  receipt_url: string | null;
  capture_method: string | null;
  created_at: string;
}
export const COBRANCA_CAMPOS =
  "id, user_id, cliente_id, tipo, referencia, valor, vencimento, status, link_url, enviado_em, lembrete_em, atraso_em, pago_em, receipt_url, capture_method, created_at";

interface CliMin {
  id: string;
  nome: string;
  whatsapp: string;
  mensalidade: number;
  vencimento_dia: number;
  status: string;
  ativado_em: string | null;
}

export const hojeBrasilia = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000); // b - a
export const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function textoCobranca(modelo: string, c: Pick<CliMin, "nome">, cob: Pick<Cobranca, "valor" | "vencimento" | "link_url">) {
  return modelo
    .replaceAll("{empresa}", c.nome)
    .replaceAll("{valor}", brl(Number(cob.valor)))
    .replaceAll("{vencimento}", dataBR(cob.vencimento))
    .replaceAll("{link}", cob.link_url ?? "");
}

// Cria o link na InfinitePay (Pix ou cartão). order_nsu = id da cobrança, pra dar baixa certa depois.
export async function criarLink(cfg: HypeConfig, cob: Pick<Cobranca, "id" | "valor" | "tipo" | "referencia">, cli: Pick<CliMin, "nome" | "whatsapp">): Promise<string> {
  if (!cfg.infinitepay_handle) throw new Error("Cadastre sua InfiniteTag em HYPE → Configurações → Financeiro.");
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  const wa = waDigits(cli.whatsapp);
  const descricao = cob.tipo === "ativacao" ? `Entrega expressa (2h) — site ${cli.nome}` : `Mensalidade ${cob.referencia.slice(5, 7)}/${cob.referencia.slice(0, 4)} — site ${cli.nome}`;
  const res = await fetch(`${API}/links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      handle: cfg.infinitepay_handle,
      order_nsu: cob.id,
      items: [{ quantity: 1, price: Math.round(Number(cob.valor) * 100), description: descricao.slice(0, 120) }],
      ...(secret ? { webhook_url: `${appUrl()}/api/public/hype/infinitepay?s=${encodeURIComponent(secret)}` } : {}),
      ...(wa ? { customer: { name: cli.nome, phone_number: `+${wa}` } } : {}),
    }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`InfinitePay: ${String(j.message ?? j.error ?? `HTTP ${res.status}`)}`);
  const url = (j.url ?? j.link ?? j.checkout_url ?? (j.data as Record<string, unknown> | undefined)?.url) as string | undefined;
  if (!url) throw new Error("InfinitePay não devolveu o link.");
  return url;
}

// Gera (ou devolve) a cobrança e garante que tem link.
export async function garantirCobranca(
  db: SupabaseClient,
  cfg: HypeConfig,
  userId: string,
  cli: CliMin,
  tipo: Cobranca["tipo"],
  referencia: string,
  valor: number,
  vencimento: string,
): Promise<Cobranca> {
  let { data: cob } = await db.from("hype_cobrancas").select(COBRANCA_CAMPOS).eq("cliente_id", cli.id).eq("referencia", referencia).maybeSingle();
  if (!cob) {
    const ins = await db.from("hype_cobrancas").insert({ user_id: userId, cliente_id: cli.id, tipo, referencia, valor, vencimento }).select(COBRANCA_CAMPOS).single();
    if (ins.error) throw ins.error;
    cob = ins.data;
  }
  const c = cob as Cobranca;
  if (!c.link_url && c.status === "pendente") {
    const url = await criarLink(cfg, c, cli);
    await db.from("hype_cobrancas").update({ link_url: url }).eq("id", c.id);
    c.link_url = url;
  }
  return c;
}

async function enviar(cfg: HypeConfig, cli: CliMin, texto: string) {
  const creds = credsDe(cfg);
  const wa = waDigits(cli.whatsapp);
  if (!creds) throw new Error("Configure o WhatsApp da HYPE (prospecção) pra mandar as cobranças.");
  if (!wa) throw new Error(`${cli.nome} está sem WhatsApp na ficha.`);
  await sendText(creds, wa, texto);
}

export async function enviarCobranca(db: SupabaseClient, cfg: HypeConfig, cli: CliMin, cob: Cobranca) {
  await enviar(cfg, cli, textoCobranca(cfg.cobranca_msg, cli, cob));
  await db.from("hype_cobrancas").update({ enviado_em: new Date().toISOString() }).eq("id", cob.id);
}

// Batida (junto com a da prospecção): gera a cobrança do mês, manda o link, lembra no dia e avisa atraso.
export async function tickFinanceiro(db: SupabaseClient, userId: string): Promise<Record<string, unknown>> {
  const cfg = await lerConfig(db, userId);
  if (!cfg.infinitepay_handle || !horarioComercial()) return { pulou: true };
  const hoje = hojeBrasilia();
  const mes = hoje.slice(0, 7);
  const { data: clis } = await db
    .from("hype_clientes")
    .select("id, nome, whatsapp, mensalidade, vencimento_dia, status, ativado_em")
    .eq("user_id", userId)
    .eq("status", "ativo")
    .gt("mensalidade", 0);
  let acoes = 0;
  const erros: string[] = [];
  for (const cli of (clis ?? []) as CliMin[]) {
    if (acoes >= 5) break; // poucas por batida
    const venc = `${mes}-${String(cli.vencimento_dia).padStart(2, "0")}`;
    // primeiro mês: se ativou depois do vencimento deste mês, a primeira mensalidade é a do mês que vem
    if (cli.ativado_em && hojeBrasilia(new Date(cli.ativado_em)) > venc) continue;
    if (diasEntre(hoje, venc) > cfg.cobranca_dias_antes) continue; // ainda é cedo
    try {
      const cob = await garantirCobranca(db, cfg, userId, cli, "mensalidade", mes, Number(cli.mensalidade), venc);
      if (cob.status !== "pendente") continue;
      const atraso = diasEntre(venc, hoje); // positivo = dias de atraso
      if (!cob.enviado_em) {
        await enviarCobranca(db, cfg, cli, cob);
        acoes++;
      } else if (atraso >= 0 && !cob.lembrete_em) {
        await enviar(cfg, cli, textoCobranca(LEMBRETE_PADRAO, cli, cob));
        await db.from("hype_cobrancas").update({ lembrete_em: new Date().toISOString() }).eq("id", cob.id);
        acoes++;
      } else if (atraso >= 3 && !cob.atraso_em) {
        await enviar(cfg, cli, textoCobranca(ATRASO_PADRAO, cli, cob));
        await db.from("hype_cobrancas").update({ atraso_em: new Date().toISOString() }).eq("id", cob.id);
        const meu = waDigits(cfg.meu_whatsapp);
        const creds = credsDe(cfg);
        if (meu && creds) await sendText(creds, meu, `⚠ ${cli.nome}: mensalidade de ${brl(Number(cob.valor))} com ${atraso} dias de atraso.`).catch(() => {});
        acoes++;
      }
    } catch (e) {
      erros.push(`${cli.nome}: ${(e as Error).message}`);
    }
  }
  return { acoes, erros };
}

// Webhook da InfinitePay: confere o pagamento na própria InfinitePay (o aviso não tem assinatura) e dá baixa.
export async function confirmarPagamento(db: SupabaseClient, userId: string, p: Record<string, unknown>) {
  const orderNsu = String(p.order_nsu ?? "");
  const slug = String(p.invoice_slug ?? p.slug ?? "");
  const transactionNsu = String(p.transaction_nsu ?? "");
  if (!orderNsu || !slug || !transactionNsu) return { ignorado: "aviso incompleto" };
  const { data: cob } = await db.from("hype_cobrancas").select(COBRANCA_CAMPOS).eq("id", orderNsu).maybeSingle();
  if (!cob) return { ignorado: "cobrança não encontrada" };
  if (cob.status === "pago") return { ok: true, ja: true };
  const cfg = await lerConfig(db, userId);
  const res = await fetch(`${API}/payment_check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handle: cfg.infinitepay_handle, order_nsu: orderNsu, transaction_nsu: transactionNsu, slug }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { success?: boolean; paid?: boolean; capture_method?: string };
  if (!j.success || !j.paid) return { ok: false, motivo: "InfinitePay não confirmou o pagamento" };
  await db
    .from("hype_cobrancas")
    .update({
      status: "pago",
      pago_em: new Date().toISOString(),
      transaction_nsu: transactionNsu,
      invoice_slug: slug,
      receipt_url: (p.receipt_url as string) ?? null,
      capture_method: j.capture_method ?? (p.capture_method as string) ?? null,
    })
    .eq("id", cob.id);
  const { data: cli } = await db.from("hype_clientes").select("nome").eq("id", cob.cliente_id).maybeSingle();
  const meu = waDigits(cfg.meu_whatsapp);
  const creds = credsDe(cfg);
  if (meu && creds) {
    await sendText(creds, meu, `💰 Pagamento recebido: ${cli?.nome ?? "cliente"} — ${cob.tipo === "ativacao" ? "entrega expressa" : `mensalidade ${dataBR(cob.vencimento)}`} (${brl(Number(cob.valor))}).`).catch(() => {});
  }
  return { ok: true, pago: true };
}
