import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { normOrigem, type OrigemSoma } from "./shared";

// ssOtica (API Consultiva, só leitura). Só o servidor usa. Docs: https://apidocs.ipe.digital/docs/v1
const BASE = "https://app.ssotica.com.br/api/v1";

// ---------------------------------------------------------------- token criptografado
// A chave sai da service role do Supabase (que só existe na Vercel). Se ela for trocada um dia, é só colar os tokens de novo.
function chave(): Buffer {
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.");
  return Buffer.from(hkdfSync("sha256", base, "trafic-insight-hub", "ssotica-token-v1", 32));
}

export function cifrar(token: string, dono: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv);
  c.setAAD(Buffer.from(dono));
  const enc = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}

export function decifrar(v: string, dono: string): string {
  try {
    const b = Buffer.from(v, "base64");
    const d = createDecipheriv("aes-256-gcm", chave(), b.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(dono));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new Error("Não consegui abrir o token guardado. Cole o token dessa loja de novo.");
  }
}

// ---------------------------------------------------------------- chamadas
const ERROS: Record<string, string> = {
  API_NAO_CONTRATADA: "Essa loja ainda não contratou a API no ssOtica.",
  EMPRESA_NAO_ENCONTRADA: "O CNPJ ou licença não pertence à rede desse token.",
  CONTRATO_ILEGIVEL: "O ssOtica não conseguiu conferir o contrato agora. Tente de novo em alguns minutos.",
};

interface Pagina {
  totalPages: number;
  totalItems: number | null;
  data: Array<Record<string, unknown>>;
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pagina(token: string, loja: string, since: string, until: string, page: number, perPage: number, deadline: number): Promise<Pagina> {
  const q = new URLSearchParams({ inicio_periodo: since, fim_periodo: until, page: String(page), perPage: String(perPage) });
  q.set(loja.includes("-") ? "empresa" : "cnpj", loja);
  for (let tentativa = 0; ; tentativa++) {
    const resta = deadline - Date.now();
    if (resta < 1000) throw new Error("O ssOtica demorou demais pra responder. Tente atualizar essa loja de novo.");
    let res: Response | null = null;
    try {
      res = await fetch(`${BASE}/integracoes/vendas/periodo?${q}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(resta, 30_000)),
      });
    } catch {
      /* sem resposta: tenta de novo abaixo */
    }
    if (res?.ok) {
      const b = (await res.json().catch(() => null)) as Record<string, unknown> | unknown[] | null;
      if (Array.isArray(b)) return { totalPages: 1, totalItems: null, data: b as Pagina["data"] };
      if (!b || !Array.isArray(b.data)) throw new Error("O ssOtica respondeu num formato inesperado.");
      return { totalPages: Number(b.totalPages) || 1, totalItems: b.totalItems == null ? null : Number(b.totalItems), data: b.data as Pagina["data"] };
    }
    if (res?.status === 401) throw new Error("Token recusado pelo ssOtica (inválido, trocado ou usuário bloqueado).");
    if (res && res.status !== 429 && res.status < 500) {
      const b = (await res.json().catch(() => ({}))) as { error?: unknown; error_info?: unknown };
      const cod = String(b.error ?? "");
      throw new Error(ERROS[cod] ?? `O ssOtica recusou a consulta (${cod.slice(0, 40) || res.status}).`);
    }
    const pausa = res?.status === 429 ? (Number(res.headers.get("retry-after")) || 10) * 1000 : 2000;
    if (tentativa >= 2 || Date.now() + pausa > deadline - 2000) {
      throw new Error(res?.status === 429 ? "Limite de consultas do ssOtica atingido. Espere 1 minuto e atualize de novo." : "O ssOtica não respondeu. Tente de novo em alguns minutos.");
    }
    await espera(pausa);
  }
}

export async function testar(token: string, loja: string, dia: string): Promise<void> {
  await pagina(token, loja, dia, dia, 1, 1, Date.now() + 25_000);
}

// "1234.56", "1.234,56" ou número → centavos
export function centavos(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : 0;
  const s = String(v ?? "").replace(/[^\d,.-]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function origensDa(venda: Record<string, unknown>): string[] {
  const v = venda.origensCliente ?? venda.origens_cliente;
  const lista = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  const nomes = lista.map((x) => {
    if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      return String(o.nome ?? o.descricao ?? "");
    }
    return String(x ?? "");
  });
  return [...new Set(nomes.map(normOrigem).filter(Boolean))].sort();
}

export interface SomaVendas {
  vendas: number;
  faturamento: number;
  origens: OrigemSoma[];
}

// Soma as vendas na memória e descarta o resto (nome, CPF, telefone do cliente nunca são gravados).
export async function somarVendas(token: string, loja: string, since: string, until: string, deadline: number): Promise<SomaVendas> {
  const vistos = new Set<string>();
  const por = new Map<string, OrigemSoma>();
  let vendas = 0;
  let total = 0;
  let recebidos = 0;
  for (let p = 1; ; p++) {
    const r = await pagina(token, loja, since, until, p, 100, deadline);
    for (const v of r.data) {
      recebidos++;
      const id = String(v.id ?? `${p}-${recebidos}`);
      if (vistos.has(id)) continue;
      vistos.add(id);
      if (/CANCEL|EXCLU/i.test(String(v.status ?? ""))) continue;
      const c = centavos(v.valor_liquido);
      const o = origensDa(v);
      const k = o.join("\n");
      const s = por.get(k) ?? { o, n: 0, v: 0 };
      s.n++;
      s.v += c;
      por.set(k, s);
      vendas++;
      total += c;
    }
    if (p >= r.totalPages) {
      // Nunca grava um mês pela metade.
      if (r.totalItems != null && vistos.size < r.totalItems) throw new Error("O ssOtica devolveu a lista incompleta. Atualize essa loja de novo.");
      break;
    }
  }
  return { vendas, faturamento: total / 100, origens: [...por.values()].map((s) => ({ ...s, v: s.v / 100 })) };
}
