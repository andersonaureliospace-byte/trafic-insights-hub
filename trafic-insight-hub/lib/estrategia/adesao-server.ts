// Dez/2026: Adesão das ofertas — banco, disparo, leitura dos grupos e aviso de quem não respondeu.
// Envio: usa o motor dos Disparos (estr_disparos). Respostas: wa_messages (histórico do WhatsApp gravado pelo n8n).

import type { SupabaseClient } from "@supabase/supabase-js";
import { llmJson } from "@/lib/ai/llm";
import { cleanParts, createDisparo, type DisparoPart } from "@/lib/estrategia/disparos";
import { gravarDisparosAgendados, lerDisparosAgendados } from "@/lib/estrategia/disparos-agendados";
import { loadConfig } from "@/lib/estrategia/auditorias/run";
import { loadGestorNumbers, toWhats } from "@/lib/estrategia/auditorias/gestores";
import { requireWhatsappInstance } from "@/lib/whatsapp/instance";
import { sendText } from "@/lib/whatsapp/client";
import { LOJAS_PROPRIAS_KEY, adesaoAutomatica, lojaPropria, nomeDePropria, obsDaEquipe, proximoCodigo, type Adesao, type Anexo, type Campanha, type ContaAdesao, type DadosAdesao, type Escolha, type Exame, type Promo, type Situacao } from "./adesao";
import { SISTEMA, falaDePromo, interpretar, montarPergunta, pareceSim, temConteudo, type MsgGrupo } from "./adesao-leitura";

const normId = (id: string) => String(id ?? "").replace(/^act_/, "");
const HORA = 3600_000;
const MAX_AVISOS = 3; // cada conta entra no aviso no máximo 3 dias
const RELER_DIAS = 7; // depois de respondido, por quantos dias uma mudança de ideia ainda é lida

interface Row {
  mes: string;
  ad_account_id: string;
  cliente: string;
  group_id: string | null;
  disparo_id: string | null;
  enviado_em: string | null;
  envio_erro: string | null;
  situacao: Situacao;
  escolhas: Record<string, Escolha> | null;
  outras: string | null;
  prazos: string | null;
  observacao: string | null;
  respondeu_em: string | null;
  respondeu_por: string | null;
  manual: boolean;
  marcado_por: string | null;
  lido_ate: string | null;
  lembrete_em: string | null;
  avisado_em: string | null;
  avisos: number;
  exame_tem?: boolean | null; // colunas do SQL 0071
  exame_valor?: number | string | null;
  exame_texto?: string | null; // coluna do SQL 0072
}

function erroSql(e: { message: string }): Error {
  if (/exame_texto/.test(e.message)) return new Error("Falta rodar o SQL 0072_adesao_exame_texto.sql no Supabase.");
  if (/exame_(tem|valor)/.test(e.message)) return new Error("Falta rodar o SQL 0071_adesao_exame.sql no Supabase.");
  return /ofertas_(campanhas|adesao)/.test(e.message) && /(does not exist|schema cache|find the table)/i.test(e.message)
    ? new Error("Falta rodar o SQL 0068_adesao_ofertas.sql no Supabase.")
    : new Error(e.message);
}

export async function lerCampanha(db: SupabaseClient, userId: string, mes: string): Promise<Campanha | null> {
  const { data, error } = await db.from("ofertas_campanhas").select("mes, promos, mensagem, anexos, avisar_horas, created_at").eq("user_id", userId).eq("mes", mes).maybeSingle();
  if (error) throw erroSql(error);
  return (data as Campanha | null) ?? null;
}

// A campanha que está no quadro: a mais nova.
async function codigoAtual(db: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await db.from("ofertas_campanhas").select("mes").eq("user_id", userId).order("mes", { ascending: false }).limit(1);
  if (error) throw erroSql(error);
  return (data?.[0]?.mes as string | undefined) ?? null;
}

async function lerLinhas(db: SupabaseClient, userId: string, mes: string): Promise<Row[]> {
  const { data, error } = await db.from("ofertas_adesao").select("*").eq("user_id", userId).eq("mes", mes).limit(1000);
  if (error) throw erroSql(error);
  return (data ?? []) as Row[];
}

async function lerMarcadas(db: SupabaseClient, userId: string): Promise<Record<string, boolean>> {
  const { data, error } = await db.from("user_ui_prefs").select("pref_value").eq("user_id", userId).eq("pref_key", LOJAS_PROPRIAS_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  const v = data?.pref_value;
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, boolean>) : {};
}

// mudancas = { conta: é própria? }. Guarda só o que for diferente do que o nome já diz.
export async function salvarLojasProprias(db: SupabaseClient, userId: string, mudancas: Record<string, boolean>): Promise<void> {
  const [marcadas, contas] = await Promise.all([lerMarcadas(db, userId), lerContas(db, userId)]);
  const nomes = new Map(contas.map((c) => [c.id, c.nome]));
  const novo = { ...marcadas };
  for (const [k, v] of Object.entries(mudancas)) {
    const id = normId(k);
    const nome = nomes.get(id);
    if (nome === undefined || typeof v !== "boolean") continue;
    if (v === nomeDePropria(nome)) delete novo[id];
    else novo[id] = v;
  }
  const { error } = await db.from("user_ui_prefs").upsert({ user_id: userId, pref_key: LOJAS_PROPRIAS_KEY, pref_value: novo }, { onConflict: "user_id,pref_key" });
  if (error) throw new Error(error.message);
}

// Contas da carteira com o grupo de WhatsApp de cada uma (o da ficha; se não tiver, o ligado no WhatsApp do Hub).
async function lerContas(db: SupabaseClient, userId: string): Promise<Array<{ id: string; nome: string; responsavel: string | null; grupo: string | null; ativa: boolean }>> {
  const [{ data: binds, error }, { data: chats }] = await Promise.all([
    db.from("account_bindings").select("ad_account_id, client_name, responsible, wa_group_id, archived, active").eq("user_id", userId),
    db.from("wa_mirror_chats").select("chat_jid, ad_account_ids").eq("user_id", userId),
  ]);
  if (error) throw new Error(error.message);
  const ligado = new Map<string, string>();
  for (const c of chats ?? []) {
    if (!String(c.chat_jid).endsWith("@g.us")) continue;
    for (const a of (c.ad_account_ids as string[] | null) ?? []) ligado.set(normId(a), c.chat_jid as string);
  }
  return (binds ?? []).map((b) => {
    const id = normId(b.ad_account_id as string);
    const ficha = String(b.wa_group_id ?? "");
    return {
      id,
      nome: String(b.client_name ?? "").trim() || id,
      responsavel: String(b.responsible ?? "").trim() || null,
      grupo: ficha.endsWith("@g.us") ? ficha : (ligado.get(id) ?? null),
      ativa: !b.archived && b.active !== false,
    };
  });
}

// Traz do disparo a hora em que cada grupo recebeu (ou o erro). Devolve as contas que ainda estão na fila.
async function sincronizarEnvios(db: SupabaseClient, userId: string, mes: string, rows: Row[]): Promise<Set<string>> {
  const naFila = new Set<string>();
  const faltam = rows.filter((r) => r.disparo_id && !r.enviado_em);
  if (!faltam.length) return naFila;
  const ids = [...new Set(faltam.map((r) => r.disparo_id as string))];
  const [{ data: itens }, { data: disparos }] = await Promise.all([
    db.from("estr_disparo_itens").select("disparo_id, group_id, status, error, sent_at").eq("user_id", userId).in("disparo_id", ids).limit(1000),
    db.from("estr_disparos").select("id, status").eq("user_id", userId).in("id", ids),
  ]);
  const vivo = new Set((disparos ?? []).filter((d) => d.status === "rodando" || d.status === "pausado").map((d) => d.id as string));
  const item = new Map((itens ?? []).map((i) => [`${i.disparo_id}|${i.group_id}`, i]));
  await Promise.all(
    faltam.map(async (r) => {
      const i = item.get(`${r.disparo_id}|${r.group_id}`);
      if (i?.status === "pendente" && vivo.has(r.disparo_id as string)) naFila.add(r.ad_account_id);
      const enviado = i?.status === "ok" ? ((i.sent_at as string | null) ?? new Date().toISOString()) : null;
      const erro = i?.status === "erro" ? String(i.error ?? "Falhou").slice(0, 300) : null;
      if (enviado === r.enviado_em && erro === r.envio_erro) return;
      r.enviado_em = enviado;
      r.envio_erro = erro;
      await db.from("ofertas_adesao").update({ enviado_em: enviado, envio_erro: erro }).eq("user_id", userId).eq("mes", mes).eq("ad_account_id", r.ad_account_id);
    }),
  );
  return naFila;
}

export async function dadosAdesao(db: SupabaseClient, userId: string, allowed: Set<string> | null): Promise<DadosAdesao> {
  const mes = (await codigoAtual(db, userId)) ?? "";
  const [campanha, linhas, contas, marcadas] = await Promise.all([
    mes ? lerCampanha(db, userId, mes) : null,
    mes ? lerLinhas(db, userId, mes) : [],
    lerContas(db, userId),
    lerMarcadas(db, userId),
  ]);
  const naFila = await sincronizarEnvios(db, userId, mes, linhas);
  const porId = new Map(linhas.map((r) => [r.ad_account_id, r]));
  const out: ContaAdesao[] = contas
    .filter((c) => (c.ativa || porId.has(c.id)) && (!allowed || allowed.has(c.id)))
    .map((c) => {
      const r = porId.get(c.id);
      const adesao: Adesao | null = r
        ? {
            enviado_em: r.enviado_em,
            envio_erro: r.envio_erro,
            na_fila: naFila.has(c.id),
            situacao: r.situacao,
            escolhas: r.escolhas ?? {},
            outras: r.outras,
            prazos: r.prazos,
            observacao: r.observacao,
            respondeu_em: r.respondeu_em,
            respondeu_por: r.respondeu_por,
            manual: r.manual,
            marcado_por: r.marcado_por,
            lembrete_em: r.lembrete_em,
            exame: r.exame_tem == null ? null : { tem: r.exame_tem, valor: r.exame_valor == null ? null : Number(r.exame_valor), texto: r.exame_texto ?? null },
          }
        : null;
      const propria = lojaPropria(c.nome, c.id, marcadas);
      return { id: c.id, nome: c.nome, responsavel: c.responsavel, grupo: c.grupo, propria, adesao: propria ? adesaoAutomatica(adesao, campanha?.promos ?? []) : adesao };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { mes, campanha, contas: out, podeEnviar: !allowed };
}

export interface NovoEnvio {
  mes: string | null; // null = campanha nova: zera o quadro
  promos: Promo[];
  mensagem: string;
  anexos: Anexo[];
  avisarHoras: number;
  contas: string[];
  agendarPara: Date | null;
}

// Um grupo com duas contas recebe a mensagem uma vez só.
function alvosDe(contas: Array<{ nome: string; grupo: string | null }>) {
  const m = new Map<string, string[]>();
  for (const c of contas) if (c.grupo) m.set(c.grupo, [...(m.get(c.grupo) ?? []), c.nome]);
  return [...m].map(([id, nomes]) => ({ id, name: nomes.join(" e "), cliente: nomes.join(" e ") }));
}

function partesDe(mensagem: string, anexos: Anexo[]): DisparoPart[] {
  if (!mensagem.trim()) throw new Error("Escreva a mensagem.");
  return cleanParts([...anexos.map((a) => ({ kind: "media", text: "", ...a })), { kind: "text", text: mensagem }]);
}

// O disparo nasce pausado; só começa depois que as contas já estão ligadas nele (senão um envio ficaria sem dono).
async function soltarDisparo(db: SupabaseClient, userId: string, id: string, agendarPara: Date | null) {
  if (agendarPara) {
    const list = (await lerDisparosAgendados(db, userId)).filter((a) => a.id !== id);
    await gravarDisparosAgendados(db, userId, [...list, { id, quando: agendarPara.toISOString() }]);
    return;
  }
  const now = new Date().toISOString();
  const { error } = await db.from("estr_disparos").update({ status: "rodando", next_at: now, updated_at: now }).eq("id", id).eq("user_id", userId);
  if (error) throw new Error(error.message);
}

// Campanha nova: o que a anterior ainda tinha pra mandar é cancelado, senão sairia pergunta velha com o quadro já zerado.
async function pararEnviosDe(db: SupabaseClient, userId: string, mes: string): Promise<void> {
  const ids = [...new Set((await lerLinhas(db, userId, mes)).map((r) => r.disparo_id).filter((v): v is string => !!v))];
  if (!ids.length) return;
  const { error } = await db.from("estr_disparos").update({ status: "parado", updated_at: new Date().toISOString() }).eq("user_id", userId).in("id", ids).in("status", ["rodando", "pausado"]);
  if (error) throw new Error(error.message);
  const agendados = await lerDisparosAgendados(db, userId);
  if (agendados.some((a) => ids.includes(a.id))) await gravarDisparosAgendados(db, userId, agendados.filter((a) => !ids.includes(a.id)));
}

export async function enviarCampanha(db: SupabaseClient, userId: string, pedido: NovoEnvio): Promise<{ grupos: number }> {
  const atual = await codigoAtual(db, userId);
  if (pedido.mes && pedido.mes !== atual) throw new Error("O quadro já foi zerado por outra campanha. Atualize a tela.");
  const n = { ...pedido, mes: pedido.mes ?? proximoCodigo(atual) };
  const existente = pedido.mes ? await lerCampanha(db, userId, n.mes) : null;
  const promos = existente ? existente.promos : n.promos;
  if (!promos.length) throw new Error("Coloque ao menos uma promoção.");
  const parts = partesDe(n.mensagem, n.anexos);
  const linhas = await lerLinhas(db, userId, n.mes);
  const naFila = await sincronizarEnvios(db, userId, n.mes, linhas);
  const porId = new Map(linhas.map((r) => [r.ad_account_id, r]));
  const pedidas = new Set(n.contas.map(normId));
  const alvo = (await lerContas(db, userId)).filter((c) => {
    if (!c.ativa || !c.grupo || !pedidas.has(c.id)) return false;
    const r = porId.get(c.id);
    return !r || (!r.enviado_em && !naFila.has(c.id) && r.situacao === "aguardando"); // nunca manda duas vezes
  });
  if (!alvo.length) throw new Error("Nenhuma dessas contas está esperando envio.");

  if (!existente) {
    if (atual) await pararEnviosDe(db, userId, atual);
    const { error } = await db
      .from("ofertas_campanhas")
      .insert({ user_id: userId, mes: n.mes, promos, mensagem: n.mensagem, anexos: n.anexos, avisar_horas: n.avisarHoras });
    if (error) throw /duplicate/i.test(error.message) ? new Error("Essa campanha já foi criada. Atualize a tela.") : erroSql(error);
  }
  const disparoId = await createDisparo(db, userId, { parts, alvos: alvosDe(alvo), intervalMin: 10, intervalMax: 20, agendado: true });
  const { error: e2 } = await db.from("ofertas_adesao").upsert(
    alvo.map((c) => ({ user_id: userId, mes: n.mes, ad_account_id: c.id, cliente: c.nome, group_id: c.grupo, disparo_id: disparoId, enviado_em: null, envio_erro: null })),
    { onConflict: "user_id,mes,ad_account_id" },
  );
  if (e2) {
    await db.from("estr_disparos").update({ status: "parado" }).eq("id", disparoId);
    throw erroSql(e2);
  }
  await soltarDisparo(db, userId, disparoId, n.agendarPara);
  return { grupos: alvosDe(alvo).length };
}

export async function enviarLembrete(db: SupabaseClient, userId: string, mes: string, contas: string[], mensagem: string): Promise<{ grupos: number }> {
  const parts = partesDe(mensagem, []);
  const pedidas = new Set(contas.map(normId));
  const alvo = (await lerLinhas(db, userId, mes)).filter((r) => pedidas.has(r.ad_account_id) && r.enviado_em && r.group_id && r.situacao !== "respondeu");
  if (!alvo.length) throw new Error("Nenhuma dessas contas está sem resposta.");
  const alvos = alvosDe(alvo.map((r) => ({ nome: r.cliente, grupo: r.group_id })));
  const id = await createDisparo(db, userId, { parts, alvos, intervalMin: 10, intervalMax: 20, agendado: true });
  const { error } = await db
    .from("ofertas_adesao")
    .update({ lembrete_em: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("mes", mes)
    .in("ad_account_id", alvo.map((r) => r.ad_account_id));
  if (error) throw new Error(error.message);
  await soltarDisparo(db, userId, id, null);
  return { grupos: alvos.length };
}

export interface Edicao {
  situacao?: Situacao;
  escolhas?: Record<string, Escolha>;
  outras?: string;
  prazos?: string;
  observacao?: string;
  exame?: Exame | null; // null = volta pra "não informado"
  soltar?: boolean; // apaga a marcação e devolve pra IA acompanhar
}

export async function salvarConta(db: SupabaseClient, userId: string, mes: string, contaId: string, e: Edicao, quem: string): Promise<void> {
  const id = normId(contaId);
  const camp = await lerCampanha(db, userId, mes);
  if (!camp) throw new Error("Essa campanha não existe mais. Atualize a tela.");
  const conta = (await lerContas(db, userId)).find((c) => c.id === id);
  if (!conta) throw new Error("Conta não encontrada.");
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { user_id: userId, mes, ad_account_id: id, cliente: conta.nome, updated_at: now };
  if (e.soltar) {
    Object.assign(patch, { situacao: "aguardando", escolhas: {}, outras: null, observacao: null, respondeu_em: null, respondeu_por: null, manual: false, marcado_por: null, lido_ate: null });
  } else {
    const txt = (v: string) => v.trim().slice(0, 1000) || null;
    if (e.outras !== undefined) patch.outras = txt(e.outras);
    if (e.prazos !== undefined) patch.prazos = txt(e.prazos);
    if (e.observacao !== undefined) patch.observacao = txt(e.observacao);
    if (e.exame !== undefined) {
      const v = e.exame?.tem && typeof e.exame.valor === "number" && e.exame.valor >= 0 && e.exame.valor < 10_000 ? Math.round(e.exame.valor * 100) / 100 : null;
      patch.exame_tem = e.exame ? e.exame.tem === true : null;
      const texto = typeof e.exame?.texto === "string" ? e.exame.texto.trim().slice(0, 300) || null : null;
      patch.exame_valor = texto ? null : v;
      const antes = texto ? null : (await lerLinhas(db, userId, mes)).find((r) => r.ad_account_id === id)?.exame_texto;
      if (texto || antes) patch.exame_texto = texto;
    }
    if (e.situacao || e.escolhas) {
      const ok = new Set(camp.promos.map((p) => p.id));
      const { data: atual } = await db.from("ofertas_adesao").select("escolhas, respondeu_em, situacao").eq("user_id", userId).eq("mes", mes).eq("ad_account_id", id).maybeSingle();
      // Loja própria que ainda está no automático: mexer numa promoção não pode apagar as outras.
      const automatica = atual?.situacao !== "respondeu" && lojaPropria(conta.nome, id, await lerMarcadas(db, userId));
      const escolhas: Record<string, Escolha> = automatica
        ? Object.fromEntries(camp.promos.map((p) => [p.id, "sim" as const]))
        : { ...((atual?.escolhas as Record<string, Escolha> | null) ?? {}) };
      for (const [k, v] of Object.entries(e.escolhas ?? {})) if (ok.has(k) && ["sim", "adaptada", "nao"].includes(v)) escolhas[k] = v;
      patch.situacao = e.situacao ?? "respondeu";
      patch.escolhas = escolhas;
      patch.manual = true;
      patch.marcado_por = quem;
      if (patch.situacao === "respondeu" && !atual?.respondeu_em) patch.respondeu_em = now;
    }
  }
  const { error } = await db.from("ofertas_adesao").upsert(patch, { onConflict: "user_id,mes,ad_account_id" });
  if (error) throw erroSql(error);
}

export interface RelatorioAdesao {
  lidos: number;
  marcados: number;
  avisadas: number;
  pendentes: number;
  erros: string[];
}

// A batida: lê os grupos que receberam a campanha do quadro, marca o que o cliente respondeu e avisa o
// estrategista de quem passou do prazo sem responder. Roda com a chave do servidor.
export async function conferirAdesao(db: SupabaseClient, userId: string, opts: { avisar: boolean; budgetMs?: number }): Promise<RelatorioAdesao> {
  const fim = Date.now() + (opts.budgetMs ?? 45_000);
  const rel: RelatorioAdesao = { lidos: 0, marcados: 0, avisadas: 0, pendentes: 0, erros: [] };
  const { data: camps, error } = await db
    .from("ofertas_campanhas")
    .select("mes, promos, mensagem, anexos, avisar_horas")
    .eq("user_id", userId)
    .order("mes", { ascending: false })
    .limit(1);
  if (error) throw erroSql(error);

  for (const camp of (camps ?? []) as Campanha[]) {
    const linhas = await lerLinhas(db, userId, camp.mes);
    await sincronizarEnvios(db, userId, camp.mes, linhas);
    await lerRespostas(db, userId, camp, linhas, fim, rel);
    if (opts.avisar) await avisarSemResposta(db, userId, camp, rel);
  }
  return rel;
}

// Observação que a equipe escreveu antes de o cliente responder não é apagada pela frase dele.
const juntar = (r: Row, frase: string) => (r.situacao === "aguardando" && obsDaEquipe(r.observacao) ? `${obsDaEquipe(r.observacao)} / ${frase}` : frase);

async function lerRespostas(db: SupabaseClient, userId: string, camp: Campanha, linhas: Row[], fim: number, rel: RelatorioAdesao): Promise<void> {
  const grupos = new Map<string, Row[]>();
  for (const r of linhas) {
    if (r.manual || !r.enviado_em || !r.group_id) continue;
    if (r.situacao === "respondeu" && Date.now() - Date.parse(r.enviado_em) > RELER_DIAS * 24 * HORA) continue;
    grupos.set(r.group_id, [...(grupos.get(r.group_id) ?? []), r]);
  }
  const fila = [...grupos.entries()].sort((a, b) => String(a[1][0].lido_ate ?? "").localeCompare(String(b[1][0].lido_ate ?? "")));

  const um = async ([jid, rows]: [string, Row[]]) => {
    const enviado = rows.map((r) => r.enviado_em as string).sort()[0];
    const desde = rows.map((r) => r.lido_ate ?? enviado).sort()[0];
    const { data: novas, error } = await db
      .from("wa_messages")
      .select("body, created_at")
      .eq("user_id", userId)
      .eq("chat_jid", jid)
      .eq("da_equipe", false)
      .eq("from_me", false)
      .eq("from_api", false)
      .gt("ts", enviado)
      .gt("created_at", desde)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);
    if (!novas?.length) return;
    const aberto = rows.some((r) => r.situacao !== "respondeu");
    const vale = novas.some((m) => temConteudo(String(m.body ?? "")) && (aberto || falaDePromo(String(m.body ?? ""))));
    const lido_ate = novas[novas.length - 1].created_at as string;
    const onde = (id: string) => db.from("ofertas_adesao").update({ lido_ate }).eq("user_id", userId).eq("mes", camp.mes).eq("ad_account_id", id);
    if (vale) {
      const { data: conversa, error: e2 } = await db
        .from("wa_messages")
        .select("body, ts, sender_name, da_equipe, from_me")
        .eq("user_id", userId)
        .eq("chat_jid", jid)
        .eq("from_api", false)
        .gt("ts", enviado)
        .order("ts", { ascending: false })
        .limit(60);
      if (e2) throw new Error(e2.message);
      // A pergunta vai junto: sem ela um "Aprovado!!!" sozinho não quer dizer nada pra IA.
      const msgs: MsgGrupo[] = [{ cliente: false, nome: null, texto: camp.mensagem, ts: enviado }, ...(conversa ?? [])
        .filter((m) => temConteudo(String(m.body ?? "")))
        .reverse()
        .map((m) => ({ cliente: !m.da_equipe && !m.from_me, nome: String(m.sender_name ?? "").trim() || null, texto: String(m.body), ts: m.ts as string }))].filter((m) => m.texto.trim());
      const bruto = await llmJson<unknown>(SISTEMA, montarPergunta(camp.promos, rows.map((r) => r.cliente), msgs), { temperature: 0, maxTokens: 1500 });
      rel.lidos++;
      const lidas = interpretar(bruto, camp.promos, rows.length, msgs);
      const onde1 = (r: Row, patch: Record<string, unknown>) =>
        db.from("ofertas_adesao").update({ ...patch, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("mes", camp.mes).eq("ad_account_id", r.ad_account_id);
      // Resposta curta e clara ("Aprovado!!!") que a IA não marcou: vai pra "Conferir", pra não passar batida.
      const sim = msgs.find((m) => m.cliente && pareceSim(m.texto));
      for (const [i, r] of rows.entries()) {
        if (!sim || r.situacao !== "aguardando" || lidas.some((l) => l.conta === i && l.situacao)) continue;
        const { error: e4 } = await onde1(r, { situacao: "conferir", observacao: juntar(r, `"${sim.texto.trim().slice(0, 300)}"`), respondeu_em: sim.ts, respondeu_por: sim.nome, avisado_em: null, avisos: 0 }).eq("manual", false);
        if (e4) throw new Error(e4.message);
        rel.marcados++;
      }
      for (const l of lidas) {
        const r = rows[l.conta];
        // O exame que alguém já preencheu não é trocado pela IA.
        if (l.exame && (r.exame_tem == null || (r.exame_tem && r.exame_valor == null && !r.exame_texto && l.exame.valor != null))) {
          const { error: e5 } = await onde1(r, { exame_tem: l.exame.tem, exame_valor: l.exame.valor });
          if (e5) rel.erros.push(`${r.cliente}: ${erroSql(e5).message}`);
          else rel.marcados++;
        }
        if (!l.situacao) continue;
        if (r.situacao === "respondeu" && l.situacao === "conferir") continue; // comentário depois de aderir não desfaz a adesão
        const { data: ok, error: e3 } = await db
          .from("ofertas_adesao")
          .update({
            situacao: l.situacao,
            escolhas: l.escolhas,
            outras: l.outras,
            prazos: l.prazos ?? r.prazos,
            observacao: juntar(r, l.observacao),
            respondeu_em: l.respondeu_em,
            respondeu_por: l.respondeu_por,
            updated_at: new Date().toISOString(),
            ...(l.situacao === "conferir" && r.situacao !== "conferir" ? { avisado_em: null, avisos: 0 } : {}),
          })
          .eq("user_id", userId)
          .eq("mes", camp.mes)
          .eq("ad_account_id", r.ad_account_id)
          .eq("manual", false) // alguém marcou à mão enquanto a IA lia: vale a marcação
          .select("ad_account_id");
        if (e3) throw new Error(e3.message);
        rel.marcados += ok?.length ?? 0;
      }
    }
    await Promise.all(rows.map((r) => onde(r.ad_account_id)));
  };

  // 3 grupos por vez, até acabar o tempo; o que faltar fica pra próxima batida.
  let i = 0;
  await Promise.all(
    [0, 1, 2].map(async () => {
      while (i < fila.length) {
        if (Date.now() > fim - 15_000) {
          rel.pendentes += fila.length - i;
          i = fila.length;
          return;
        }
        const g = fila[i++];
        try {
          await um(g);
        } catch (e) {
          rel.erros.push(`${g[1][0].cliente}: ${(e as Error).message.slice(0, 160)}`);
        }
      }
    }),
  );
}

const diaSP = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

// Segunda a sexta, das 8h às 18h (Brasília).
export function horaDeAvisar(now = new Date()): boolean {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", hour12: false }).formatToParts(now);
  const wd = p.find((x) => x.type === "weekday")?.value ?? "";
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0) % 24;
  return wd !== "Sat" && wd !== "Sun" && h >= 8 && h < 18;
}

export function quemAvisar<R extends Pick<Row, "situacao" | "manual" | "enviado_em" | "lembrete_em" | "avisado_em" | "avisos">>(rows: R[], horas: number, now = new Date()): R[] {
  if (!horas) return [];
  const passou = (r: R, folga: number) => {
    const base = Math.max(Date.parse(r.enviado_em ?? ""), r.lembrete_em ? Date.parse(r.lembrete_em) : 0);
    return now.getTime() - base >= horas * HORA - folga;
  };
  const cand = rows.filter((r) => {
    if (r.manual || !r.enviado_em || r.situacao === "respondeu" || r.avisos >= MAX_AVISOS) return false;
    return !r.avisado_em || diaSP(new Date(r.avisado_em)) !== diaSP(now); // no máximo um aviso por dia
  });
  const conferir = cand.filter((r) => r.situacao === "conferir");
  const mudos = cand.filter((r) => r.situacao === "aguardando");
  // O disparo leva uns minutos entre os grupos: quando o primeiro vence, os que vencem em 1 hora vão no mesmo aviso.
  const vencidos = mudos.some((r) => passou(r, 0)) ? mudos.filter((r) => passou(r, HORA)) : [];
  return [...vencidos, ...conferir];
}

// O número das Automações; se estiver vazio, o que está na lista de gestores com o nome do próprio estrategista.
async function meuWhatsapp(db: SupabaseClient, userId: string): Promise<string> {
  const cfg = await loadConfig(db, userId);
  if (cfg.myWhatsapp) return toWhats(cfg.myWhatsapp);
  const { data } = await db.from("hub_members").select("display_name").eq("user_id", userId).maybeSingle();
  const nome = String(data?.display_name ?? "").trim().toLowerCase();
  return nome ? ((await loadGestorNumbers(db, userId)).get(nome) ?? "") : "";
}

async function avisarSemResposta(db: SupabaseClient, userId: string, camp: Campanha, rel: RelatorioAdesao): Promise<void> {
  if (!horaDeAvisar()) return;
  const marcadas = await lerMarcadas(db, userId);
  const linhas = (await lerLinhas(db, userId, camp.mes)).filter((r) => !lojaPropria(r.cliente, r.ad_account_id, marcadas)); // relê: a IA acabou de marcar
  const alvo = quemAvisar(linhas, camp.avisar_horas);
  if (!alvo.length) return;
  const meu = await meuWhatsapp(db, userId);
  if (!meu) {
    rel.erros.push("Sem o WhatsApp do estrategista (Automações ou lista de gestores): aviso não enviado.");
    return;
  }
  const resp = new Map((await lerContas(db, userId)).map((c) => [c.id, c.responsavel ?? "Sem responsável"]));
  const mudos = alvo.filter((r) => r.situacao === "aguardando");
  const conferir = alvo.filter((r) => r.situacao === "conferir");
  const txt = [`📣 *Adesão das ofertas*`];
  if (mudos.length) {
    txt.push("", `⏳ *Sem resposta (${mudos.length})*`);
    const g = new Map<string, string[]>();
    for (const r of mudos) g.set(resp.get(r.ad_account_id) ?? "Sem responsável", [...(g.get(resp.get(r.ad_account_id) ?? "Sem responsável") ?? []), r.cliente]);
    for (const [nome, contas] of [...g].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"))) txt.push(`*${nome}*`, ...contas.sort().map((c) => `• ${c}`));
  }
  if (conferir.length) {
    txt.push("", `❓ *Responderam, mas não ficou claro (${conferir.length})*`);
    for (const r of conferir) txt.push(`• ${r.cliente}: ${(r.observacao ?? "").slice(0, 160)}`);
  }
  const inst = await requireWhatsappInstance(db as never, userId);
  const agora = new Date().toISOString();
  const marcar = (r: Row, v: { avisado_em: string | null; avisos: number }) =>
    db.from("ofertas_adesao").update(v).eq("user_id", userId).eq("mes", camp.mes).eq("ad_account_id", r.ad_account_id);
  // Marca antes de mandar: se duas batidas se cruzarem, o aviso não sai repetido. Se o envio falhar, desmarca.
  await Promise.all(alvo.map((r) => marcar(r, { avisado_em: agora, avisos: r.avisos + 1 })));
  try {
    const t = txt.join("\n");
    for (let i = 0; i < t.length; i += 3500) await sendText({ api_url: inst.api_url, token: inst.token }, meu, t.slice(i, i + 3500));
    rel.avisadas += alvo.length;
  } catch (e) {
    await Promise.all(alvo.map((r) => marcar(r, { avisado_em: r.avisado_em, avisos: r.avisos })));
    rel.erros.push(`aviso: ${(e as Error).message.slice(0, 160)}`);
  }
}
