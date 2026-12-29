"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HypeHeader } from "@/components/hype/shell";
import { Btn, Card, fmtBRL } from "@/components/estrategia/ui";
import { moedaFmt } from "@/components/hype/meta/base";
import { PenteFino } from "@/components/hype/meta/pente-fino";

// Etapa 379: clicar no cliente (Meta) abre a conta por dentro — desempenho, auditoria, relatório, Instagram e criação.
// Etapa 375: Tráfego da HYPE — clientes pessoais que investem em anúncio. Duas abas: Meta Ads (pela API, token
// próprio da HYPE) e Google Ads (foto de hora em hora mandada pelo script do Google Ads).

type Plat = "meta" | "google";
interface Met {
  gasto: number;
  conversoes: number | null;
}
interface Linha {
  id: string;
  conta_id: string;
  nome: string;
  cliente: string;
  verba_mensal: number;
  cpa_meta: number | null;
  status: "ok" | "atencao" | "problema";
  situacao: string;
  saldo: number | null;
  saldo_rotulo: string;
  orcamento_diario: number | null;
  hoje: Met | null;
  mes: Met | null;
  cpa_mes: number | null;
  ritmo: { devia: number; diferenca: number } | null;
  alertas: string[];
  sync_em?: string | null;
  saldo_estimado_em?: string | null;
  resultado_rotulo?: string;
  moeda?: string;
}

const COR = {
  ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  atencao: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  problema: "bg-red-500/15 text-red-700 dark:text-red-300",
};
const input = "h-8 rounded-md border border-zinc-300 bg-white px-2 text-sm dark:border-white/10 dark:bg-[#14223F]";
const conv = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
const fmtConta = (p: Plat, id: string) => (p === "google" && id.length === 10 ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id);

function Editar({ l, google, onDone }: { l: Linha; google: boolean; onDone: () => void }) {
  const [cliente, setCliente] = useState(l.cliente);
  const [verba, setVerba] = useState(String(l.verba_mensal || ""));
  const [cpa, setCpa] = useState(l.cpa_meta == null ? "" : String(l.cpa_meta));
  const [saldo, setSaldo] = useState("");
  const [recarga, setRecarga] = useState("");
  async function salvar(extra: Record<string, unknown> = {}) {
    await fetch("/api/hype/trafego", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: l.id, cliente, verba_mensal: Number(verba) || 0, cpa_meta: cpa === "" ? null : Number(cpa), ...extra }),
    });
    onDone();
  }
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg bg-zinc-100 p-2 text-xs dark:bg-white/5">
      <label className="flex flex-col gap-0.5">Cliente<input value={cliente} onChange={(e) => setCliente(e.target.value)} className={`${input} w-44`} /></label>
      <label className="flex flex-col gap-0.5">Verba do mês (R$)<input type="number" min={0} value={verba} onChange={(e) => setVerba(e.target.value)} className={`${input} w-28`} /></label>
      <label className="flex flex-col gap-0.5">CPA ideal (R$)<input type="number" min={0} step="0.01" value={cpa} onChange={(e) => setCpa(e.target.value)} className={`${input} w-24`} /></label>
      {google ? (
        <>
          <label className="flex flex-col gap-0.5" title="O valor de Faturamento → Resumo → fundos disponíveis, no Google Ads">
            Saldo atual no Google (R$)
            <input type="number" min={0} step="0.01" value={saldo} onChange={(e) => setSaldo(e.target.value)} placeholder={l.saldo_rotulo === "saldo estimado" && l.saldo != null ? String(l.saldo.toFixed(2)) : ""} className={`${input} w-32`} />
          </label>
          <label className="flex flex-col gap-0.5">
            ou + recarga (R$)
            <input type="number" min={0} step="0.01" value={recarga} onChange={(e) => setRecarga(e.target.value)} className={`${input} w-28`} />
          </label>
        </>
      ) : null}
      <Btn
        small
        primary
        onClick={() => void salvar({ ...(saldo !== "" ? { saldo_atual: Number(saldo) } : {}), ...(recarga !== "" ? { recarga: Number(recarga) } : {}) })}
      >
        Salvar
      </Btn>
      <Btn small onClick={onDone}>Cancelar</Btn>
      <button onClick={() => void salvar({ ativo: false })} className="ml-auto text-red-600 hover:underline dark:text-red-400">Remover do painel</button>
    </div>
  );
}

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Escolher a conta digitando parte do nome (sem ligar pra acento) ou do ID.
function BuscarConta({ contas, valor, onEscolher }: { contas: Array<{ id: string; nome: string }> | null; valor: string; onEscolher: (id: string) => void }) {
  const [q, setQ] = useState("");
  const escolhida = contas?.find((c) => c.id === valor);
  if (escolhida)
    return (
      <span className="flex h-8 items-center gap-2 text-sm">
        {escolhida.nome} ({escolhida.id})
        <Btn small onClick={() => onEscolher("")}>Trocar</Btn>
      </span>
    );
  const palavras = semAcento(q).split(/\s+/).filter(Boolean);
  const achadas = contas?.filter((c) => palavras.every((p) => semAcento(`${c.nome} ${c.id}`).includes(p))) ?? [];
  return (
    <div className="flex w-96 max-w-full flex-col gap-1">
      <input
        type="search"
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && achadas.length === 1) onEscolher(achadas[0].id);
        }}
        placeholder={contas ? `Pesquisar por nome ou ID (${contas.length} contas)` : "Carregando contas…"}
        aria-label="Pesquisar conta de anúncio"
        className={input}
      />
      <div className="max-h-64 overflow-y-auto rounded-md border border-zinc-200 dark:border-white/10">
        {achadas.map((c) => (
          <button key={c.id} type="button" onClick={() => onEscolher(c.id)} className="block w-full px-2.5 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
            {c.nome} <span className="text-[11px] text-zinc-500">{c.id}</span>
          </button>
        ))}
        {contas && !achadas.length ? <p className="p-2.5 text-sm text-zinc-500">Nenhuma conta encontrada.</p> : null}
      </div>
    </div>
  );
}

export function Trafego() {
  const [plat, setPlat] = useState<Plat>("meta");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [adicionar, setAdicionar] = useState(false);
  const [contasMeta, setContasMeta] = useState<Array<{ id: string; nome: string }> | null>(null);
  const [tokenProprio, setTokenProprio] = useState(true);
  const [novaConta, setNovaConta] = useState("");
  const [novoCliente, setNovoCliente] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [atualizado, setAtualizado] = useState<Date | null>(null);
  const [pente, setPente] = useState(false);
  const fecharPente = useCallback(() => setPente(false), []);

  const carregar = useCallback(async (p: Plat) => {
    setLinhas(null);
    setErro(null);
    const d = await fetch(`/api/hype/trafego?plataforma=${p}`, { cache: "no-store" }).then((r) => r.json());
    if (d.error) setErro(d.error);
    else {
      setLinhas(d.linhas as Linha[]);
      setAtualizado(new Date());
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga ao trocar de aba
    void carregar(plat);
  }, [plat, carregar]);

  async function abrirAdicionar() {
    setAdicionar(true);
    if (!contasMeta) {
      const d = await fetch("/api/hype/trafego/meta-contas", { cache: "no-store" }).then((r) => r.json());
      if (d.error) setErro(d.error);
      else {
        setContasMeta(d.contas);
        setTokenProprio(!!d.proprio);
      }
    }
  }
  async function salvarNova() {
    const c = contasMeta?.find((x) => x.id === novaConta);
    if (!c) return;
    const d = await fetch("/api/hype/trafego", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plataforma: "meta", conta_id: c.id, nome: c.nome, cliente: novoCliente || c.nome }),
    }).then((r) => r.json());
    if (d.error) return setErro(d.error);
    setAdicionar(false);
    setNovaConta("");
    setNovoCliente("");
    void carregar("meta");
  }
  // Etapa 379: põe no painel todas as contas que o token da HYPE enxerga e que ainda não estão
  async function adicionarTodas() {
    const tem = new Set((linhas ?? []).map((l) => l.conta_id));
    for (const c of (contasMeta ?? []).filter((x) => !tem.has(x.id))) {
      const d = await fetch("/api/hype/trafego", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plataforma: "meta", conta_id: c.id, nome: c.nome, cliente: c.nome }) }).then((r) => r.json());
      if (d.error) {
        setErro(d.error);
        break;
      }
    }
    setAdicionar(false);
    void carregar("meta");
  }
  async function copiarScript() {
    const d = await fetch("/api/hype/trafego/google-script", { cache: "no-store" }).then((r) => r.json());
    if (d.error) return setErro(d.error);
    await navigator.clipboard.writeText(d.script);
    setAviso("Script copiado. Cole no Google Ads (Ferramentas → Ações em massa → Scripts) e agende Diariamente, de manhã (ex.: 7h).");
  }

  const problemas = (linhas ?? []).filter((l) => l.status === "problema").length;
  const atencao = (linhas ?? []).filter((l) => l.status === "atencao").length;
  const emReais = (linhas ?? []).filter((l) => !l.moeda || l.moeda === "BRL"); // conta em dólar não entra na soma
  const gastoHoje = emReais.reduce((n, l) => n + (l.hoje?.gasto ?? 0), 0);
  const gastoMes = emReais.reduce((n, l) => n + (l.mes?.gasto ?? 0), 0);
  const ordenadas = [...(linhas ?? [])].sort((a, b) => ["problema", "atencao", "ok"].indexOf(a.status) - ["problema", "atencao", "ok"].indexOf(b.status) || a.cliente.localeCompare(b.cliente, "pt-BR"));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader
        title="Tráfego"
        sub={`Seus clientes de anúncio (fora da SPEED) · ${atualizado ? `atualizado às ${atualizado.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "carregando…"}`}
      >
        <div className="inline-flex overflow-hidden rounded-lg border border-zinc-300 dark:border-white/10" role="tablist">
          {(["meta", "google"] as Plat[]).map((p) => (
            <button
              key={p}
              role="tab"
              aria-selected={plat === p}
              onClick={() => {
                setPlat(p);
                setEditando(null);
                setAviso(null);
              }}
              className={`px-3 py-1.5 text-sm font-medium ${plat === p ? "bg-blue-600 text-white" : "hover:bg-zinc-100 dark:hover:bg-white/5"}`}
            >
              {p === "meta" ? "Meta Ads" : "Google Ads"}
            </button>
          ))}
        </div>
        <Btn onClick={() => void carregar(plat)}>↻ Atualizar</Btn>
      </HypeHeader>

      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <span><b className="tabular-nums">{linhas?.length ?? 0}</b> contas</span>
          {problemas ? <span className="font-semibold text-red-600 dark:text-red-400">● {problemas} com problema</span> : null}
          {atencao ? <span className="font-semibold text-amber-600 dark:text-amber-400">● {atencao} em atenção</span> : null}
          <span>Gasto hoje <b>{fmtBRL(gastoHoje)}</b></span>
          <span>No mês <b>{fmtBRL(gastoMes)}</b></span>
          <span className="ml-auto flex gap-2">
            {plat === "meta" ? <Btn small onClick={() => setPente(true)}>Pente fino</Btn> : null}
            {plat === "meta" ? <Btn small primary onClick={() => void abrirAdicionar()}>+ Adicionar conta do Meta</Btn> : <Btn small primary onClick={() => void copiarScript()}>📋 Copiar script do Google Ads</Btn>}
          </span>
        </div>
        {aviso ? <p className="text-sm text-emerald-700 dark:text-emerald-400">{aviso}</p> : null}
        {erro ? <p className="text-sm text-red-600 dark:text-red-400">{erro}</p> : null}

        {plat === "meta" && adicionar ? (
          <Card className="flex flex-wrap items-end gap-2 p-3 text-xs">
            <div className="flex flex-col gap-0.5">
              Conta de anúncio
              <BuscarConta contas={contasMeta?.filter((c) => !linhas?.some((l) => l.conta_id === c.id)) ?? null} valor={novaConta} onEscolher={setNovaConta} />
            </div>
            <label className="flex flex-col gap-0.5">Nome do cliente<input value={novoCliente} onChange={(e) => setNovoCliente(e.target.value)} className={`${input} w-48`} /></label>
            <Btn small primary onClick={() => void salvarNova()} disabled={!novaConta}>Adicionar</Btn>
            {tokenProprio && contasMeta?.some((c) => !linhas?.some((l) => l.conta_id === c.id)) ? <Btn small onClick={() => void adicionarTodas()} disabled={!linhas}>Adicionar todas ({contasMeta.filter((c) => !linhas?.some((l) => l.conta_id === c.id)).length})</Btn> : null}
            <Btn small onClick={() => setAdicionar(false)}>Cancelar</Btn>
            {!tokenProprio ? <p className="w-full text-amber-700 dark:text-amber-300">Esta lista é do token da SPEED: o token da HYPE ainda não está salvo em Configurações.</p> : null}
          </Card>
        ) : null}

        {plat === "google" && linhas && linhas.length === 0 ? (
          <Card className="p-4 text-sm">
            <h2 className="font-semibold">Como ligar o Google Ads</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-zinc-600 dark:text-zinc-300">
              <li>Clique em &quot;Copiar script do Google Ads&quot;.</li>
              <li>No Google Ads da conta (ou da sua conta de administrador, se as 3 estiverem nela): Ferramentas → Ações em massa → Scripts → botão +.</li>
              <li>Apague o que vier escrito, cole o script, clique em Autorizar e depois em Visualizar/Executar uma vez.</li>
              <li>Salve e mude a frequência pra &quot;Diariamente&quot;, de manhã (ex.: 7h).</li>
              <li>A conta aparece aqui sozinha. Depois é só clicar em editar pra pôr o nome do cliente, a verba e o CPA ideal.</li>
            </ol>
          </Card>
        ) : null}

        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] tracking-wide text-zinc-500 uppercase">
              <tr className="border-b border-zinc-200 dark:border-white/10">
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2">Conta / pagamento</th>
                <th className="px-3 py-2 text-right">{plat === "meta" ? "Saldo" : "Limite"}</th>
                <th className="px-3 py-2 text-right">Orçamento/dia</th>
                <th className="px-3 py-2 text-right">Hoje</th>
                <th className="px-3 py-2 text-right">Mês</th>
                <th className="px-3 py-2 text-right">CPA mês</th>
                <th className="px-3 py-2">Alertas</th>
              </tr>
            </thead>
            <tbody>
              {linhas == null && !erro ? (
                <tr><td colSpan={8} className="px-3 py-6 text-center text-zinc-500">Carregando…</td></tr>
              ) : ordenadas.length === 0 ? (
                <tr><td colSpan={8} className="px-3 py-6 text-center text-zinc-500">{plat === "meta" ? "Nenhuma conta ainda. Use \"Adicionar conta do Meta\"." : "Nenhuma conta do Google ainda."}</td></tr>
              ) : (
                ordenadas.flatMap((l) => [
                  <tr key={l.id} className="border-b border-zinc-100 align-top last:border-0 dark:border-white/5">
                    <td className="px-3 py-2">
                      {plat === "meta" ? <Link href={`/hype/trafego/${l.conta_id}`} className="font-semibold text-blue-700 hover:underline dark:text-blue-300">{l.cliente || l.nome}</Link> : <div className="font-semibold">{l.cliente || l.nome}</div>}
                      <div className="text-[11px] text-zinc-500">{l.nome} · {fmtConta(plat, l.conta_id)}</div>
                      <button onClick={() => setEditando(editando === l.id ? null : l.id)} className="text-[11px] text-blue-700 hover:underline dark:text-blue-300">editar</button>
                      {plat === "meta" ? <Link href={`/hype/trafego/${l.conta_id}?criar=1`} className="ml-3 text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-300">+ criar anúncio</Link> : null}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${COR[l.status]}`}>{l.situacao}</span>
                      {l.sync_em ? <div className="mt-1 text-[11px] text-zinc-500">dados de {new Date(l.sync_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {l.saldo == null ? <span className="text-[11px] text-zinc-500">{l.saldo_rotulo || "—"}</span> : <>{moedaFmt(l.moeda ?? "BRL")(l.saldo)}<div className="text-[11px] text-zinc-500">{l.saldo_rotulo}</div></>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.orcamento_diario == null ? "—" : moedaFmt(l.moeda ?? "BRL")(l.orcamento_diario)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {l.hoje ? <>{moedaFmt(l.moeda ?? "BRL")(l.hoje.gasto)}<div className="text-[11px] text-zinc-500">{conv(l.hoje.conversoes)} {l.resultado_rotulo || "conv."}</div></> : "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {l.mes ? (
                        <>
                          {moedaFmt(l.moeda ?? "BRL")(l.mes.gasto)}
                          {l.verba_mensal ? <span className="text-[11px] text-zinc-500"> / {moedaFmt(l.moeda ?? "BRL")(l.verba_mensal)}</span> : null}
                          <div className="text-[11px] text-zinc-500">{conv(l.mes.conversoes)} {l.resultado_rotulo || "conv."}</div>
                          {l.ritmo ? (
                            <div className={`text-[11px] font-semibold ${l.ritmo.diferenca < 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                              {l.ritmo.diferenca < 0 ? `atrasado ${moedaFmt(l.moeda ?? "BRL")(-l.ritmo.diferenca)}` : `adiantado ${moedaFmt(l.moeda ?? "BRL")(l.ritmo.diferenca)}`}
                            </div>
                          ) : null}
                        </>
                      ) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {l.cpa_mes == null ? "—" : moedaFmt(l.moeda ?? "BRL")(l.cpa_mes)}
                      {l.cpa_meta ? <div className={`text-[11px] ${l.cpa_mes != null && l.cpa_mes > l.cpa_meta ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500"}`}>meta {moedaFmt(l.moeda ?? "BRL")(l.cpa_meta)}</div> : null}
                    </td>
                    <td className="px-3 py-2">
                      {l.alertas.length ? (
                        <ul className="space-y-0.5 text-xs">
                          {l.alertas.map((a) => (
                            <li key={a} className={l.status === "problema" ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-300"}>• {a}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">Tudo certo</span>
                      )}
                    </td>
                  </tr>,
                  editando === l.id ? (
                    <tr key={`${l.id}-ed`}>
                      <td colSpan={8} className="px-3 pb-3">
                        <Editar
                          l={l}
                          google={plat === "google"}
                          onDone={() => {
                            setEditando(null);
                            void carregar(plat);
                          }}
                        />
                      </td>
                    </tr>
                  ) : null,
                ])
              )}
            </tbody>
          </table>
        </Card>
        {pente ? <PenteFino onFechar={fecharPente} /> : null}
        <p className="text-[11px] text-zinc-500">
          {plat === "meta"
            ? "Clique no cliente pra abrir a conta. Conversões = o resultado principal de cada conta (conversas, compras, visitas ao perfil…). \"a pagar\" = conta com cartão/fatura. Dados ao vivo da Meta ao abrir ou clicar em Atualizar."
            : "Google: o script manda os dados 1 vez por dia, de manhã (gasto e saldo valem até ali). O Google não informa o saldo da conta pré-paga — informe o saldo (editar) e o Hub desconta o gasto sozinho; a cada recarga, some em \"+ recarga\". Avisos de saldo/pagamento/conta parada vão pro seu WhatsApp de hora em hora (08h–20h)."}
        </p>
      </div>
    </div>
  );
}
