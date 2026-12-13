"use client";

import { useEffect, useMemo, useState } from "react";
import { PageHeader, useEstr } from "@/components/estrategia/shell";
import { Btn, Card } from "@/components/estrategia/ui";
import { loadClientes, matchesResp, type Cliente } from "@/components/estrategia/use-carteira";
import { useSolicitacoes } from "@/components/estrategia/solicitacoes";
import {
  ETAPAS,
  ETAPA_BY_ID,
  TIPOS,
  TIPO_BY_ID,
  atrasada,
  fmtData,
  fmtDataHora,
  fmtTempo,
  hojeSP,
  lembreteVencido,
  proximaEtapa,
  type EtapaSolicitacao,
} from "@/lib/estrategia/solicitacoes";

// Etapa 377: telas Solicitações e Lembretes do Hub estratégico.

function useClientes() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  useEffect(() => {
    loadClientes()
      .then((l) => setClientes(l.filter((c) => !c.archived)))
      .catch(() => setClientes([]));
  }, []);
  return clientes;
}

// Campo de cliente: digita e escolhe da lista (carteira). Nome fora da carteira também vale.
function ClienteCampo({ clientes, value, onChange }: { clientes: Cliente[]; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <input
        list="estr-clientes-lista"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Cliente"
        aria-label="Cliente"
        className="h-9 min-w-[14rem] flex-1 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
      />
      <datalist id="estr-clientes-lista">
        {clientes.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
    </>
  );
}

const achar = (clientes: Cliente[], nome: string) => {
  const n = nome.trim().toLowerCase();
  const c = clientes.find((x) => x.name.trim().toLowerCase() === n);
  return { id: c?.id ?? null, name: c?.name ?? nome.trim() };
};

function useRespFiltro(clientes: Cliente[]) {
  const { ui } = useEstr();
  const respPorId = useMemo(() => new Map(clientes.map((c) => [c.id, c.responsible])), [clientes]);
  return (contaId: string | null) => (ui.resp ? matchesResp(ui.resp, contaId ? (respPorId.get(contaId) ?? null) : null) : true);
}

// ---------- Solicitações ----------

export function SolicitacoesTela() {
  const { solicitacoes, error, loaded, now, criarSolicitacao, mudarEtapa, apagarSolicitacao } = useSolicitacoes();
  const clientes = useClientes();
  const passaResp = useRespFiltro(clientes);
  const [nome, setNome] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"abertas" | EtapaSolicitacao>("abertas");

  const visiveis = solicitacoes.filter((s) => passaResp(s.ad_account_id));
  const cont = (e: EtapaSolicitacao) => visiveis.filter((s) => s.etapa === e).length;
  const lista = visiveis
    .filter((s) => (filtro === "abertas" ? s.etapa !== "enviado" : s.etapa === filtro))
    .sort((a, b) => (filtro === "enviado" ? b.etapa_at.localeCompare(a.etapa_at) : a.created_at.localeCompare(b.created_at)));

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e) {
      setMsg(`⚠️ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Solicitações" sub="Pedidos dos clientes (arte, vídeo, copy). Pendente há 24h ou aguardando há 3 dias aparece no 🔔." />
      <div className="space-y-4 p-4 lg:p-6">
        <Card className="p-3">
          <div className="flex flex-wrap items-center gap-2">
            <ClienteCampo clientes={clientes} value={nome} onChange={setNome} />
            {TIPOS.map((t) => (
              <Btn
                key={t.id}
                primary
                disabled={busy || !nome.trim()}
                onClick={() =>
                  void run(async () => {
                    await criarSolicitacao(achar(clientes, nome), t.id);
                    setNome("");
                  }, `${t.emoji} ${t.label} criada.`)
                }
              >
                {t.emoji} {t.id === "arte" ? "Arte" : t.id === "video" ? "Vídeo" : "Copy"}
              </Btn>
            ))}
          </div>
          {msg ? <p className="mt-2 text-xs text-zinc-500">{msg}</p> : null}
        </Card>

        <div className="flex flex-wrap gap-1">
          {(
            [
              ["abertas", `Em aberto (${cont("pendente") + cont("aguardando")})`],
              ["pendente", `🔴 Pendente (${cont("pendente")})`],
              ["aguardando", `🟡 Aguardando (${cont("aguardando")})`],
              ["enviado", `✅ Enviado (${cont("enviado")})`],
            ] as Array<[typeof filtro, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFiltro(id)}
              className={`rounded-md px-2.5 py-1 text-sm ${filtro === id ? "bg-blue-600/10 font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500 dark:border-white/10">
                <th className="px-3 py-2 font-medium">Cliente</th>
                <th className="px-3 py-2 font-medium">Tarefa</th>
                <th className="px-3 py-2 font-medium">Etapa</th>
                <th className="px-3 py-2 font-medium">Criada em</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                    {loaded ? "Nada por aqui." : "Carregando…"}
                  </td>
                </tr>
              ) : (
                lista.map((s) => {
                  const atraso = atrasada(s, now);
                  const t = TIPO_BY_ID[s.tipo];
                  return (
                    <tr key={s.id} className={`border-b border-zinc-100 last:border-0 dark:border-white/5 ${atraso ? "bg-red-600/[0.07]" : ""}`}>
                      <td className="px-3 py-2">
                        <div className="font-medium">{s.client_name}</div>
                        {s.solicitado_por || s.contexto ? (
                          <div className="mt-0.5 max-w-md text-xs whitespace-pre-line text-zinc-500" title={s.contexto ?? undefined}>
                            {s.solicitado_por ? <span className="font-semibold">💬 pelo grupo · {s.solicitado_por}</span> : null}
                            {s.contexto ? <span className="line-clamp-2 block">{s.contexto}</span> : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {t?.emoji} {t?.label}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {ETAPAS.map((e) => (
                            <button
                              key={e.id}
                              disabled={busy || s.etapa === e.id}
                              onClick={() => void run(() => mudarEtapa(s.id, e.id))}
                              title={s.etapa === e.id ? "Etapa atual" : `Mudar pra ${e.label}`}
                              className={`rounded-md px-2 py-0.5 text-xs ${
                                s.etapa === e.id
                                  ? e.id === "pendente"
                                    ? "bg-red-600 font-semibold text-white"
                                    : e.id === "aguardando"
                                      ? "bg-amber-500 font-semibold text-white"
                                      : "bg-emerald-600 font-semibold text-white"
                                  : "text-zinc-500 ring-1 ring-zinc-300 hover:bg-zinc-100 dark:ring-white/10 dark:hover:bg-white/5"
                              }`}
                            >
                              {e.emoji} {e.label}
                            </button>
                          ))}
                          {s.etapa !== "enviado" ? (
                            <span className={`text-xs ${atraso ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500"}`}>
                              {atraso ? "⚠️ " : ""}há {fmtTempo(now - new Date(s.etapa_at).getTime())}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-zinc-500">{fmtDataHora(s.created_at)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {proximaEtapa(s.etapa) ? (
                          <Btn small primary disabled={busy} onClick={() => void run(() => mudarEtapa(s.id, proximaEtapa(s.etapa)!))}>
                            {ETAPA_BY_ID[proximaEtapa(s.etapa)!].emoji} {ETAPA_BY_ID[proximaEtapa(s.etapa)!].label}
                          </Btn>
                        ) : null}{" "}
                        <button
                          disabled={busy}
                          onClick={() => void run(() => apagarSolicitacao(s.id))}
                          title="Apagar"
                          aria-label={`Apagar solicitação de ${s.client_name}`}
                          className="rounded px-1 text-zinc-400 hover:text-red-600"
                        >
                          ✕
                        </button>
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

// ---------- Lembretes ----------

export function LembretesTela() {
  const { lembretes, error, loaded, criarLembrete, editarLembrete, apagarLembrete } = useSolicitacoes();
  const clientes = useClientes();
  const passaResp = useRespFiltro(clientes);
  const hoje = hojeSP();
  const [nome, setNome] = useState("");
  const [obs, setObs] = useState("");
  const [data, setData] = useState(hoje);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [verFeitos, setVerFeitos] = useState(false);

  const visiveis = lembretes.filter((l) => passaResp(l.ad_account_id));
  const abertos = visiveis.filter((l) => !l.concluido).sort((a, b) => a.data_prevista.localeCompare(b.data_prevista));
  const feitos = visiveis.filter((l) => l.concluido);
  const lista = verFeitos ? feitos : abertos;

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e) {
      setMsg(`⚠️ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Lembretes" sub="Na data prevista o lembrete aparece no 🔔 do Hub (sem WhatsApp)." />
      <div className="space-y-4 p-4 lg:p-6">
        <Card className="p-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await criarLembrete(achar(clientes, nome), obs, data);
                setNome("");
                setObs("");
                setData(hoje);
              }, "⏰ Lembrete criado.");
            }}
          >
            <ClienteCampo clientes={clientes} value={nome} onChange={setNome} />
            <input
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Observação"
              aria-label="Observação"
              className="h-9 min-w-[16rem] flex-[2] rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
            />
            <input
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              aria-label="Data prevista"
              className="h-9 rounded-lg border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]"
            />
            <Btn type="submit" primary disabled={busy || !nome.trim() || !obs.trim() || !data}>
              ⏰ Criar lembrete
            </Btn>
          </form>
          {msg ? <p className="mt-2 text-xs text-zinc-500">{msg}</p> : null}
        </Card>

        <div className="flex gap-1">
          {(
            [
              [false, `Em aberto (${abertos.length})`],
              [true, `✅ Concluídos (${feitos.length})`],
            ] as Array<[boolean, string]>
          ).map(([v, label]) => (
            <button
              key={label}
              onClick={() => setVerFeitos(v)}
              className={`rounded-md px-2.5 py-1 text-sm ${verFeitos === v ? "bg-blue-600/10 font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500 dark:border-white/10">
                <th className="px-3 py-2 font-medium">Cliente</th>
                <th className="px-3 py-2 font-medium">Observação</th>
                <th className="px-3 py-2 font-medium">Data prevista</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                    {loaded ? "Nada por aqui." : "Carregando…"}
                  </td>
                </tr>
              ) : (
                lista.map((l) => {
                  const venceu = lembreteVencido(l, hoje);
                  return (
                    <tr key={l.id} className={`border-b border-zinc-100 last:border-0 dark:border-white/5 ${venceu ? "bg-blue-600/[0.07]" : ""}`}>
                      <td className="px-3 py-2 font-medium">{l.client_name}</td>
                      <td className="px-3 py-2 whitespace-pre-wrap">{l.observacao}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {venceu ? <span className="font-semibold text-blue-600 dark:text-blue-400">⏰ {l.data_prevista === hoje ? "Hoje" : fmtData(l.data_prevista)}</span> : fmtData(l.data_prevista)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {l.concluido ? (
                          <Btn small disabled={busy} onClick={() => void run(() => editarLembrete(l.id, { concluido: false }))}>
                            Reabrir
                          </Btn>
                        ) : (
                          <Btn small primary disabled={busy} onClick={() => void run(() => editarLembrete(l.id, { concluido: true }))}>
                            ✅ Concluir
                          </Btn>
                        )}{" "}
                        <button
                          disabled={busy}
                          onClick={() => void run(() => apagarLembrete(l.id))}
                          title="Apagar"
                          aria-label={`Apagar lembrete de ${l.client_name}`}
                          className="rounded px-1 text-zinc-400 hover:text-red-600"
                        >
                          ✕
                        </button>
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
