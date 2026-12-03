import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { ETAPA_BY_ID, TIPO_BY_ID, type EtapaSolicitacao, type TipoSolicitacao } from "@/lib/estrategia/solicitacoes";

// Solicitações pelo WhatsApp — o n8n ("Solicitações pelo WhatsApp") chama com o que você manda no grupo
// GERENCIAMENTO DE TAREFAS. O envio/edição/exclusão das mensagens no grupo fica com o n8n; aqui só o banco.
//   { acao: "criar", texto }                    → "IVS ITU arte video copy" → 1 solicitação por tipo, em Pendente
//                                                  devolve { itens: [{ id, texto }] } (texto = mensagem pro grupo)
//   { acao: "vincular", id, wa_message_id }     → guarda o id da mensagem que o n8n mandou no grupo
//   { acao: "etapa", wa_message_id, etapa }     → "aguardando" (solicitado) ou "enviado" (finalizado)
//                                                  devolve { achou, texto } (texto = mensagem atualizada)
// As solicitações caem na tela Solicitações do Hub (login master). Protegido pelo WHATSAPP_DISPATCH_SECRET.

const PALAVRAS: Record<string, TipoSolicitacao> = {
  arte: "arte",
  artes: "arte",
  design: "arte",
  designer: "arte",
  video: "video",
  videos: "video",
  copy: "copy",
  copys: "copy",
  copies: "copy",
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

function textoDaMensagem(tipo: TipoSolicitacao, cliente: string, etapa: EtapaSolicitacao): string {
  const e = ETAPA_BY_ID[etapa];
  const nomeTipo = tipo === "arte" ? "ARTE" : tipo === "video" ? "VÍDEO" : "COPY";
  return `${TIPO_BY_ID[tipo].emoji} *${nomeTipo}* · ${cliente}\n${e.emoji} ${e.label}`;
}

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const body = (await request.json().catch(() => ({}))) as {
      acao?: string;
      texto?: string;
      id?: string;
      wa_message_id?: string;
      etapa?: string;
    };
    const db = createServiceClient();
    const ownerId = await getMasterId();
    if (!ownerId) throw new Error("Login master não encontrado.");

    if (body.acao === "criar") {
      const palavras = String(body.texto ?? "")
        .replace(/[,;/+|]+/g, " ")
        .split(/\s+/)
        .filter(Boolean);
      const tipos: TipoSolicitacao[] = [];
      const resto: string[] = [];
      for (const p of palavras) {
        const k = norm(p).toLowerCase();
        const tipo = PALAVRAS[k];
        if (tipo) {
          if (!tipos.includes(tipo)) tipos.push(tipo);
        } else {
          resto.push(p);
        }
      }
      // tira "e"/"de" soltos no fim (ex.: "IVS ITU arte e video")
      while (resto.length && ["E", "DE", "PRA", "PARA"].includes(norm(resto[resto.length - 1]))) resto.pop();
      const digitado = resto.join(" ").trim();
      if (!tipos.length || !digitado) {
        return NextResponse.json({
          ok: false,
          itens: [],
          erro: "Não entendi. Mande o nome do cliente e o que precisa (arte, vídeo e/ou copy).\nEx.: *IVS ITU arte video copy*",
        });
      }

      // acha o cliente cadastrado no Hub (pra ligar à conta); se não achar, fica com o nome digitado
      const { data: binds } = await db.from("account_bindings").select("*").eq("user_id", ownerId);
      const alvo = norm(digitado);
      const lista = ((binds ?? []) as Array<{ ad_account_id: string; client_name?: string | null; archived?: boolean | null }>)
        .filter((b) => !b.archived && (b.client_name ?? "").trim())
        .map((b) => ({ b, n: norm(b.client_name ?? "") }));
      const exato = lista.find((x) => x.n === alvo);
      const parecido = exato ?? lista.filter((x) => x.n.includes(alvo) || alvo.includes(x.n)).sort((a, b) => a.n.length - b.n.length)[0];
      const cliente = parecido ? (parecido.b.client_name ?? "").trim() : digitado.toUpperCase();
      const conta = parecido ? String(parecido.b.ad_account_id).replace(/^act_/, "") : null;

      const { data, error } = await db
        .from("estr_solicitacoes")
        .insert(tipos.map((tipo) => ({ user_id: ownerId, ad_account_id: conta, client_name: cliente.slice(0, 200), tipo })))
        .select("id, tipo, client_name");
      if (error) throw error;
      const itens = (data ?? []).map((r) => ({
        id: r.id as string,
        texto: textoDaMensagem(r.tipo as TipoSolicitacao, r.client_name as string, "pendente"),
      }));
      return NextResponse.json({ ok: true, cliente, achouCliente: Boolean(parecido), itens });
    }

    if (body.acao === "vincular") {
      if (!body.id || !body.wa_message_id) throw new Error("Falta id ou wa_message_id.");
      const { error } = await db
        .from("estr_solicitacoes")
        .update({ wa_message_id: String(body.wa_message_id) })
        .eq("id", body.id)
        .eq("user_id", ownerId);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    if (body.acao === "etapa") {
      const etapa = body.etapa as EtapaSolicitacao;
      if (etapa !== "aguardando" && etapa !== "enviado") throw new Error("Etapa inválida.");
      const waId = String(body.wa_message_id ?? "").trim();
      if (!waId) return NextResponse.json({ ok: true, achou: false });
      const { data, error } = await db
        .from("estr_solicitacoes")
        .update({ etapa, etapa_at: new Date().toISOString() })
        .eq("user_id", ownerId)
        .eq("wa_message_id", waId)
        .select("id, tipo, client_name, etapa");
      if (error) throw error;
      const r = data?.[0];
      if (!r) return NextResponse.json({ ok: true, achou: false });
      return NextResponse.json({
        ok: true,
        achou: true,
        texto: textoDaMensagem(r.tipo as TipoSolicitacao, r.client_name as string, r.etapa as EtapaSolicitacao),
      });
    }

    throw new Error("acao inválida (use criar, vincular ou etapa).");
  } catch (e) {
    const msg = (e as Error).message;
    if (/wa_message_id/.test(msg)) {
      return NextResponse.json({ error: "Rode o SQL supabase/migrations/0060_solicitacoes_whatsapp.sql no Supabase." }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
