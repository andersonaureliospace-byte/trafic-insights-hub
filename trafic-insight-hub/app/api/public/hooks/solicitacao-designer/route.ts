import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMasterId } from "@/lib/master";
import { loadGestorNumbers } from "@/lib/estrategia/auditorias/gestores";

// Dez/2026: Solicitação pelo grupo do CLIENTE — quando você (ou um gestor) escreve "Vou solicitar ao designer" no grupo
// de um cliente, o n8n (Filtro com a frase → HTTP Request) chama esta rota e o Hub cria a tarefa em Solicitações:
// tipo "arte" (estático ou vídeo — você ajusta depois na tela), etapa Pendente, ligada ao cliente do grupo.
// Guarda como contexto a mensagem que foi respondida (se a frase veio em resposta a uma mensagem do cliente) e quem pediu.
// Não duplica: a mesma mensagem (messageId) só cria uma vez. Mensagem mandada pelo próprio Hub/n8n (wasSentByApi) é ignorada.
// Protegido pelo WHATSAPP_DISPATCH_SECRET.
//
// Corpo (o n8n mapeia do webhook da Uazapi):
//   { chatid, texto, fromMe, sender, senderName, wasSentByApi, messageId, quotedText?, groupName? }

const FRASE_DESIGNER = /\bvou solicitar (?:ao|a|pro|pra|para o|pra o) design(?:er)?\b/i;
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const digits = (s: string) => String(s ?? "").replace(/\D/g, "");

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "WHATSAPP_DISPATCH_SECRET não configurado no servidor." }, { status: 500 });
  if (request.headers.get("x-webhook-secret") !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const chatid = String(b.chatid ?? "").trim();
    const texto = String(b.texto ?? "").trim();
    const messageId = String(b.messageId ?? "").trim() || null;
    const fromMe = b.fromMe === true || b.fromMe === "true";
    const sender = digits(String(b.sender ?? "").split("@")[0]);
    if (b.wasSentByApi === true || b.wasSentByApi === "true") return NextResponse.json({ ok: true, criado: false, motivo: "mensagem do próprio Hub/n8n" });
    if (!chatid.endsWith("@g.us")) return NextResponse.json({ ok: true, criado: false, motivo: "não é grupo" });
    if (!FRASE_DESIGNER.test(semAcento(texto))) return NextResponse.json({ ok: true, criado: false, motivo: "sem a frase" });

    const db = createServiceClient();
    const ownerId = await getMasterId(db);
    if (!ownerId) throw new Error("Login master não encontrado.");

    // quem pode pedir: você (a instância é o seu número → fromMe) ou um gestor cadastrado (Configurações → Gestores)
    const nums = await loadGestorNumbers(db, ownerId);
    let quem: string | null = fromMe ? "Você" : null;
    if (!quem && sender) for (const [nome, n] of nums) if (n === sender || n.endsWith(sender) || sender.endsWith(n)) quem = nome.replace(/\b\w/g, (c) => c.toUpperCase());
    if (!quem) return NextResponse.json({ ok: true, criado: false, motivo: "quem mandou não é você nem um gestor cadastrado" });

    // cliente do grupo: espelho do WhatsApp (contas ligadas ao grupo) ou o grupo salvo na ficha
    const [{ data: chats }, { data: binds }] = await Promise.all([
      db.from("wa_mirror_chats").select("chat_jid, name, ad_account_ids").eq("user_id", ownerId).eq("chat_jid", chatid),
      db.from("account_bindings").select("ad_account_id, client_name, wa_group_id, wa_group_name, archived").eq("user_id", ownerId),
    ]);
    const norm = (x: string) => String(x).replace(/^act_/, "");
    const lista = (binds ?? []) as Array<{ ad_account_id: string; client_name: string | null; wa_group_id: string | null; wa_group_name: string | null; archived: boolean | null }>;
    const contaEspelho = (chats?.[0]?.ad_account_ids as string[] | undefined)?.[0];
    const bind = contaEspelho
      ? lista.find((x) => norm(x.ad_account_id) === norm(contaEspelho))
      : lista.find((x) => !x.archived && x.wa_group_id === chatid);
    const conta = bind ? norm(bind.ad_account_id) : null;
    const cliente = (bind?.client_name ?? "").trim() || String(b.groupName ?? chats?.[0]?.name ?? "").trim() || "Cliente (grupo sem ficha)";

    // não duplica a mesma mensagem
    if (messageId) {
      const { data: ja, error: jaErr } = await db.from("estr_solicitacoes").select("id").eq("user_id", ownerId).eq("origem_msg_id", messageId).limit(1);
      if (!jaErr && ja?.length) return NextResponse.json({ ok: true, criado: false, motivo: "já criada", id: ja[0].id });
    }

    const quoted = String(b.quotedText ?? "").trim();
    const contexto = [quoted ? `Pedido: "${quoted.slice(0, 400)}"` : "", `Mensagem: "${texto.slice(0, 300)}"`].filter(Boolean).join("\n");
    const base = { user_id: ownerId, ad_account_id: conta, client_name: cliente.slice(0, 200), tipo: "arte" };
    let ins = await db.from("estr_solicitacoes").insert({ ...base, contexto, solicitado_por: quem, origem_msg_id: messageId }).select("id").single();
    if (ins.error && /contexto|solicitado_por|origem_msg_id|column/i.test(ins.error.message)) {
      ins = await db.from("estr_solicitacoes").insert(base).select("id").single(); // antes do SQL de dez/2026
    }
    if (ins.error) throw ins.error;
    return NextResponse.json({ ok: true, criado: true, id: ins.data?.id, cliente, achouCliente: !!bind, por: quem });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
