import { NextResponse } from "next/server";
import { requireMaster, hypeError } from "@/lib/hype/master";
import { CLIENTE_CAMPOS, type Cliente } from "@/lib/hype/clientes";

import { PLANOS as TABELA } from "@/lib/hype/planos";

const PRECO: Record<string, number> = { essencial: TABELA.essencial.preco, profissional: TABELA.profissional.preco, completo: TABELA.completo.preco };
const PLANOS = new Set(["essencial", "profissional", "completo"]);
const STATUS = new Set(["ativacao", "ativo", "pausado", "cancelado"]);

// Etapa 372: clientes da HYPE — lista, virar cliente (a partir da prospecção) e editar a ficha.
export async function GET() {
  try {
    const { db, userId } = await requireMaster();
    const { data, error } = await db.from("hype_clientes").select(CLIENTE_CAMPOS).eq("user_id", userId).order("created_at", { ascending: false });
    if (error) throw error;
    const clientes = (data ?? []) as Cliente[];
    const empIds = clientes.map((c) => c.empresa_id).filter(Boolean) as string[];
    const crmIds = clientes.map((c) => c.crm_instance_id).filter(Boolean) as string[];
    const inicioMes = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 8)}01T00:00:00-03:00`).toISOString();
    const [{ data: emps }, { data: crms }, { data: leads }] = await Promise.all([
      empIds.length ? db.from("hype_empresas").select("id, slug, cidade, nicho").in("id", empIds) : Promise.resolve({ data: [] }),
      crmIds.length ? db.from("crm_instances").select("id, public_token").in("id", crmIds) : Promise.resolve({ data: [] }),
      crmIds.length ? db.from("crm_leads").select("crm_instance_id").in("crm_instance_id", crmIds).gte("created_at", inicioMes) : Promise.resolve({ data: [] }),
    ]);
    const emp = new Map((emps ?? []).map((e) => [e.id as string, e]));
    const crm = new Map((crms ?? []).map((c) => [c.id as string, c.public_token as string]));
    const qtd: Record<string, number> = {};
    for (const l of leads ?? []) qtd[l.crm_instance_id as string] = (qtd[l.crm_instance_id as string] ?? 0) + 1;
    return NextResponse.json({
      clientes: clientes.map((c) => ({
        ...c,
        uazapi_token: c.uazapi_token ? "••••" : "",
        tem_token: !!c.uazapi_token,
        slug: c.empresa_id ? (emp.get(c.empresa_id)?.slug ?? null) : null,
        cidade: c.empresa_id ? (emp.get(c.empresa_id)?.cidade ?? "") : "",
        nicho: c.empresa_id ? (emp.get(c.empresa_id)?.nicho ?? "") : "",
        crm_token: c.crm_instance_id ? (crm.get(c.crm_instance_id) ?? null) : null,
        leads_mes: c.crm_instance_id ? (qtd[c.crm_instance_id] ?? 0) : 0,
      })),
    });
  } catch (e) {
    return hypeError(e);
  }
}

export async function POST(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const body = (await request.json()) as { empresa_id?: string; plano?: string };
    const plano = PLANOS.has(body.plano ?? "") ? (body.plano as string) : "profissional";
    const { data: e, error: e1 } = await db.from("hype_empresas").select("id, nome, place_id, telefone, telefone_intl, wa").eq("id", body.empresa_id ?? "").eq("user_id", userId).maybeSingle();
    if (e1) throw e1;
    if (!e) throw new Error("Empresa não encontrada.");
    const { data: ja } = await db.from("hype_clientes").select("id").eq("empresa_id", e.id).maybeSingle();
    if (ja) return NextResponse.json({ id: ja.id, existente: true });

    const { data: crm, error: e2 } = await db.from("crm_instances").insert({ user_id: userId, name: e.nome }).select("id").single();
    if (e2) throw e2;
    const { data: c, error: e3 } = await db
      .from("hype_clientes")
      .insert({
        user_id: userId,
        empresa_id: e.id,
        nome: e.nome,
        plano,
        place_id: e.place_id,
        whatsapp: e.wa || e.telefone_intl || e.telefone || "",
        crm_instance_id: crm.id,
        mensalidade: PRECO[plano],
        // Etapa 374: sem taxa de implantação — a 1ª mensalidade é paga no fechamento e vira o dia do vencimento
        vencimento_dia: Math.min(28, Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", day: "numeric" }).format(new Date()))),
      })
      .select("id")
      .single();
    if (e3) throw e3;
    await db.from("hype_empresas").update({ status: "fechado", na_fila: false, ia_ativa: false, precisa_humano: false }).eq("id", e.id);
    return NextResponse.json({ id: c.id });
  } catch (e) {
    return hypeError(e);
  }
}

const TEXTOS = ["nome", "dominio", "whatsapp", "uazapi_url", "palavra_chave", "msg_boas_vindas", "msg_followup", "msg_avaliacao"] as const;

export async function PATCH(request: Request) {
  try {
    const { db, userId } = await requireMaster();
    const b = (await request.json()) as Record<string, unknown>;
    const id = String(b.id ?? "");
    const patch: Record<string, unknown> = {};
    for (const k of TEXTOS) if (b[k] !== undefined) patch[k] = String(b[k] ?? "").trim();
    if (typeof patch.uazapi_url === "string") patch.uazapi_url = (patch.uazapi_url as string).replace(/\/+$/, "");
    if (patch.nome === "") throw new Error("O nome não pode ficar vazio.");
    if (typeof b.uazapi_token === "string" && b.uazapi_token && b.uazapi_token !== "••••") patch.uazapi_token = b.uazapi_token.trim();
    if (b.plano !== undefined) {
      if (!PLANOS.has(String(b.plano))) throw new Error("Plano inválido.");
      patch.plano = b.plano;
    }
    if (b.status !== undefined) {
      if (!STATUS.has(String(b.status))) throw new Error("Status inválido.");
      patch.status = b.status;
      if (b.status === "ativo") {
        const { data: cur } = await db.from("hype_clientes").select("ativado_em").eq("id", id).maybeSingle();
        if (!cur?.ativado_em) patch.ativado_em = new Date().toISOString();
      }
    }
    if (b.mensalidade !== undefined) patch.mensalidade = Math.max(0, Number(b.mensalidade) || 0);
    if (b.vencimento_dia !== undefined) patch.vencimento_dia = Math.min(28, Math.max(1, Math.round(Number(b.vencimento_dia) || 10)));
    const { error } = await db.from("hype_clientes").update(patch).eq("id", id).eq("user_id", userId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hypeError(e);
  }
}
