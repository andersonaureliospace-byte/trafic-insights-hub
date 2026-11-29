"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HypeHeader } from "@/components/hype/shell";
import { Btn, Card, fmtBRL } from "@/components/estrategia/ui";

// Etapa 373: Financeiro da HYPE — receita recorrente, recebido no mês, em aberto, atrasados e a lista de cobranças.

interface Cob {
  id: string;
  cliente_id: string;
  tipo: "mensalidade" | "ativacao";
  referencia: string;
  valor: number;
  vencimento: string;
  status: "pendente" | "pago" | "cancelado";
  link_url: string | null;
  enviado_em: string | null;
  pago_em: string | null;
  receipt_url: string | null;
  capture_method: string | null;
}
interface Cli {
  id: string;
  nome: string;
  status: string;
  mensalidade: number;
}

const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function Kpi({ t, v, cor }: { t: string; v: string; cor?: string }) {
  return (
    <Card className="p-4">
      <div className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{t}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${cor ?? ""}`}>{v}</div>
    </Card>
  );
}

export function Financeiro() {
  const [cobs, setCobs] = useState<Cob[] | null>(null);
  const [clis, setClis] = useState<Cli[]>([]);
  const [hoje, setHoje] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [filtro, setFiltro] = useState<"abertas" | "todas">("abertas");

  const carregar = useCallback(async () => {
    const d = await fetch("/api/hype/cobrancas", { cache: "no-store" }).then((r) => r.json());
    if (d.error) return setMsg({ ok: false, t: d.error });
    setCobs(d.cobrancas as Cob[]);
    setClis(d.clientes as Cli[]);
    setHoje(d.hoje as string);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    void carregar();
  }, [carregar]);

  async function acao(id: string, a: "pago" | "cancelar" | "reenviar") {
    setMsg(null);
    const d = await fetch("/api/hype/cobrancas", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, acao: a }) }).then((r) => r.json());
    setMsg(d.error ? { ok: false, t: d.error } : { ok: true, t: a === "reenviar" ? "Link reenviado no WhatsApp." : "Feito." });
    void carregar();
  }

  const nome = useMemo(() => new Map(clis.map((c) => [c.id, c.nome])), [clis]);
  const mes = hoje.slice(0, 7);
  const mrr = clis.filter((c) => c.status === "ativo").reduce((n, c) => n + Number(c.mensalidade || 0), 0);
  const recebidoMes = (cobs ?? []).filter((c) => c.status === "pago" && (c.pago_em ?? "").slice(0, 7) === mes).reduce((n, c) => n + Number(c.valor), 0);
  const abertas = (cobs ?? []).filter((c) => c.status === "pendente");
  const atrasadas = abertas.filter((c) => c.vencimento < hoje);
  const lista = filtro === "abertas" ? abertas.sort((a, b) => a.vencimento.localeCompare(b.vencimento)) : (cobs ?? []);


  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title="Financeiro" sub="Mensalidades geradas e cobradas sozinhas pela InfinitePay · baixa automática quando o cliente paga">
        {msg ? <span className={`text-xs ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.t}</span> : null}
        <Btn onClick={() => void carregar()}>↻ Atualizar</Btn>
      </HypeHeader>
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi t="Receita recorrente" v={fmtBRL(mrr)} />
          <Kpi t="Recebido no mês" v={fmtBRL(recebidoMes)} cor="text-emerald-600 dark:text-emerald-400" />
          <Kpi t="Em aberto" v={`${fmtBRL(abertas.reduce((n, c) => n + Number(c.valor), 0))} · ${abertas.length}`} />
          <Kpi t="Atrasadas" v={`${fmtBRL(atrasadas.reduce((n, c) => n + Number(c.valor), 0))} · ${atrasadas.length}`} cor={atrasadas.length ? "text-red-600 dark:text-red-400" : ""} />
        </div>

        <div className="flex items-center gap-2">
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as "abertas" | "todas")} aria-label="Filtro" className="h-9 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#141924]">
            <option value="abertas">Em aberto</option>
            <option value="todas">Todas</option>
          </select>
          <span className="text-xs text-zinc-500">Cobrança de ativação: ficha do cliente → &quot;Enviar link da ativação&quot;.</span>
        </div>

        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] tracking-wide text-zinc-500 uppercase">
              <tr className="border-b border-zinc-200 dark:border-white/10">
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="px-3 py-2">Vencimento</th>
                <th className="px-3 py-2 text-right">Valor</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Ações</th>
              </tr>
            </thead>
            <tbody>
              {cobs == null ? (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-zinc-500">Carregando…</td></tr>
              ) : lista.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-zinc-500">Nenhuma cobrança {filtro === "abertas" ? "em aberto" : "ainda"}.</td></tr>
              ) : (
                lista.map((c) => {
                  const atrasada = c.status === "pendente" && c.vencimento < hoje;
                  return (
                    <tr key={c.id} className="border-b border-zinc-100 last:border-0 dark:border-white/5">
                      <td className="px-3 py-2 font-medium">{nome.get(c.cliente_id) ?? "—"}</td>
                      <td className="px-3 py-2">{c.tipo === "ativacao" ? "Ativação" : `Mensalidade ${c.referencia.slice(5, 7)}/${c.referencia.slice(0, 4)}`}</td>
                      <td className="px-3 py-2 tabular-nums">{dataBR(c.vencimento)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtBRL(Number(c.valor))}</td>
                      <td className="px-3 py-2">
                        {c.status === "pago" ? (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            Pago{c.capture_method ? ` · ${c.capture_method === "pix" ? "Pix" : c.capture_method === "manual" ? "manual" : "cartão"}` : ""}
                          </span>
                        ) : c.status === "cancelado" ? (
                          <span className="rounded bg-zinc-500/15 px-1.5 py-0.5 text-xs">Cancelado</span>
                        ) : (
                          <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${atrasada ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>
                            {atrasada ? "Atrasada" : "Em aberto"}
                            {c.enviado_em ? " · enviada" : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1.5 text-xs">
                          {c.link_url && c.status === "pendente" ? (
                            <button onClick={() => void navigator.clipboard.writeText(c.link_url!).then(() => setMsg({ ok: true, t: "Link copiado." }))} className="text-blue-700 hover:underline dark:text-blue-300">copiar link</button>
                          ) : null}
                          {c.status === "pendente" ? (
                            <>
                              <button onClick={() => void acao(c.id, "reenviar")} className="text-blue-700 hover:underline dark:text-blue-300">reenviar</button>
                              <button onClick={() => void acao(c.id, "pago")} className="text-emerald-700 hover:underline dark:text-emerald-400">marcar pago</button>
                              <button onClick={() => void acao(c.id, "cancelar")} className="text-zinc-500 hover:underline">cancelar</button>
                            </>
                          ) : null}
                          {c.receipt_url ? <a href={c.receipt_url} target="_blank" rel="noopener" className="text-blue-700 hover:underline dark:text-blue-300">comprovante</a> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
