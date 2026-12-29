"use client";

import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Pill } from "@/components/estrategia/ui";
import { api, campo, Campo, Confirmar, Erro, intFmt, Janela, moedaFmt, Ok, type Pedido } from "@/components/hype/meta/base";
import type { Inicio } from "@/components/hype/meta/criar";
import type { Item } from "@/lib/hype/meta-contas";
import type { Agregado, Metas } from "@/lib/hype/meta-resultados";

// Etapa 379: campanhas → conjuntos → anúncios com resultado de verdade (qualquer objetivo), decisão pela meta e ações.
interface Dados {
  itens: Item[];
  principal: string | null;
  total: { gasto: number; resultados: Agregado[] };
  metas: Metas | null;
  moeda: string;
  situacao: string;
  saldo: { valor: number | null; rotulo: string };
}
const PERIODOS = { hoje: "Hoje", ontem: "Ontem", "3d": "3 dias", "7d": "7 dias", "30d": "30 dias" } as const;
const DECISAO = {
  ideal: { tone: "ok", t: "No ideal" },
  observar: { tone: "warn", t: "Tolerável" },
  caro: { tone: "bad", t: "Caro" },
  aguardar: { tone: "off", t: "Em teste" },
} as const;
const NIVEL = { campaign: "Campanha", adset: "Conjunto", ad: "Anúncio" } as const;

export function Desempenho({ conta, onCriar }: { conta: string; onCriar: (i: Inicio) => void }) {
  const [periodo, setPeriodo] = useState<keyof typeof PERIODOS>("7d");
  const [pausados, setPausados] = useState(false);
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [fechados, setFechados] = useState<Set<string>>(new Set());
  const [abrir, setAbrir] = useState<{ tipo: "orcamento" | "duplicar" | "editar"; item: Item } | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true; // trocar o período no meio da busca não pode deixar a resposta velha ganhar
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga ao trocar período/filtro
    setCarregando(true);
    setErro("");
    api<Dados>(`/api/hype/meta/conta?conta=${conta}&periodo=${periodo}${pausados ? "&pausados=1" : ""}`)
      .then((x) => vivo && setD(x))
      .catch((e: Error) => vivo && setErro(e.message))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [conta, periodo, pausados, versao]);

  const fechar = useCallback(() => setAbrir(null), []);
  const cancelar = useCallback(() => setPedido(null), []);
  const pedir = (p: Pedido) => {
    setAbrir(null);
    setOk("");
    setPedido(p);
  };
  const $ = moedaFmt(d?.moeda ?? "BRL");

  // ordem de árvore; órfão (pai fora do filtro) aparece no fim
  const linhas: Array<{ i: Item; prof: number; filhos: boolean }> = [];
  if (d) {
    const porPai = new Map<string | null, Item[]>();
    const ids = new Set(d.itens.map((i) => i.id));
    for (const i of d.itens) {
      const pai = i.pai && ids.has(i.pai) ? i.pai : null;
      porPai.set(pai, [...(porPai.get(pai) ?? []), i]);
    }
    const descer = (pai: string | null, prof: number) => {
      for (const i of (porPai.get(pai) ?? []).sort((a, b) => b.gasto - a.gasto)) {
        const filhos = porPai.has(i.id);
        linhas.push({ i, prof, filhos });
        if (filhos && !fechados.has(i.id)) descer(i.id, prof + 1);
      }
    };
    descer(null, 0);
  }
  const contar = (x: Item["decisao"]) => d?.itens.filter((i) => i.decisao === x).length ?? 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex overflow-hidden rounded-lg border border-zinc-300 dark:border-white/10">
          {(Object.keys(PERIODOS) as Array<keyof typeof PERIODOS>).map((p) => (
            <button key={p} aria-pressed={periodo === p} onClick={() => setPeriodo(p)} className={`px-3 py-1.5 text-sm font-medium ${periodo === p ? "bg-blue-600 text-white" : "hover:bg-zinc-100 dark:hover:bg-white/5"}`}>
              {PERIODOS[p]}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={pausados} onChange={(e) => setPausados(e.target.checked)} /> Mostrar pausados
        </label>
        <Btn small onClick={() => setVersao((v) => v + 1)} disabled={carregando}>{carregando ? "Carregando…" : "↻ Atualizar"}</Btn>
      </div>
      {d ? (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>Gasto <b className="tabular-nums">{$(d.total.gasto)}</b></span>
          {d.total.resultados.filter((r) => r.qtd > 0).map((r) => (
            <span key={r.rotulo}><b className="tabular-nums">{intFmt(r.qtd)}</b> {r.rotulo} a <b className="tabular-nums">{$(r.gasto / r.qtd)}</b></span>
          ))}
          <span>{d.situacao}{d.saldo.valor != null ? <> · {d.saldo.rotulo} <b className="tabular-nums">{$(d.saldo.valor)}</b></> : null}</span>
        </div>
      ) : null}
      {d?.metas ? (
        <p className="text-xs text-zinc-500">
          Meta de {d.principal ?? "resultado"}: ideal até {$(d.metas.ideal)}, tolerável até {$(d.metas.toleravel)}, decide depois de {$(d.metas.gastoMinimo)} gastos. Anúncios: {contar("ideal")} no ideal, {contar("observar")} toleráveis, {contar("caro")} caros, {contar("aguardar")} em teste.
        </p>
      ) : d ? (
        <p className="text-xs text-zinc-500">Defina o custo ideal em &quot;Metas e histórico&quot; pra ver quais anúncios manter ou pausar.</p>
      ) : null}
      <Erro>{erro}</Erro>
      <Ok>{ok}</Ok>

      <Card className={`overflow-x-auto ${carregando && d ? "opacity-60" : ""}`}>
        <table className="w-full min-w-[960px] text-sm">
          <thead className="text-left text-[11px] tracking-wide text-zinc-500 uppercase">
            <tr className="border-b border-zinc-200 dark:border-white/10">
              <th className="px-3 py-2">Nome</th>
              <th className="px-3 py-2 text-right">Orçamento</th>
              <th className="px-3 py-2 text-right">Gasto</th>
              <th className="px-3 py-2 text-right">Resultado</th>
              <th className="px-3 py-2 text-right">Custo</th>
              <th className="px-3 py-2 text-right">CTR</th>
              <th className="px-3 py-2 text-right">Freq.</th>
              <th className="px-3 py-2">Avaliação</th>
              <th className="px-3 py-2">Ações</th>
            </tr>
          </thead>
          <tbody>
            {!linhas.length ? (
              <tr><td colSpan={9} className="px-3 py-6 text-center text-zinc-500">{carregando ? "Carregando…" : erro ? "Não deu pra carregar." : "Nada ativo nesta conta. Marque \"Mostrar pausados\" pra ver o resto."}</td></tr>
            ) : null}
            {linhas.map(({ i, prof, filhos }) => (
              <tr key={i.id} className={`border-b border-zinc-100 align-top last:border-0 dark:border-white/5 ${i.nivel === "campaign" ? "bg-zinc-50 font-medium dark:bg-white/[0.03]" : ""}`}>
                <td className="max-w-md px-3 py-2" style={{ paddingLeft: 12 + prof * 20 }}>
                  <div className="flex items-start gap-1.5">
                    {filhos ? (
                      <button
                        aria-label={fechados.has(i.id) ? "Abrir" : "Fechar"}
                        aria-expanded={!fechados.has(i.id)}
                        onClick={() => setFechados((s) => {
                          const n = new Set(s);
                          if (!n.delete(i.id)) n.add(i.id);
                          return n;
                        })}
                        className="w-4 shrink-0 text-zinc-500"
                      >
                        {fechados.has(i.id) ? "▸" : "▾"}
                      </button>
                    ) : <span className="w-4 shrink-0" />}
                    <div className="min-w-0">
                      <div className="break-words">{i.nome}</div>
                      <div className="text-[11px] font-normal text-zinc-500">
                        {NIVEL[i.nivel]} · {i.encerrado ? "Encerrado" : i.situacao}
                        {i.sem_entrega && !i.encerrado ? <span className="text-amber-700 dark:text-amber-300"> · sem gasto no período</span> : null}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{i.orcamento == null ? "—" : <>{$(i.orcamento)}<span className="text-[11px] text-zinc-500">{i.orcamento_tipo === "diario" ? "/dia" : " total"}</span></>}</td>
                <td className="px-3 py-2 text-right tabular-nums">{$(i.gasto)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{i.resultado ? <>{intFmt(i.resultado.qtd)}<div className="text-[11px] font-normal whitespace-nowrap text-zinc-500">{i.resultado.rotulo}</div></> : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{$(i.resultado?.custo)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{i.impressoes ? `${i.ctr.toFixed(2).replace(".", ",")}%` : "—"}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${i.frequencia > 3 ? "font-semibold text-amber-700 dark:text-amber-300" : ""}`}>{i.frequencia ? i.frequencia.toFixed(1).replace(".", ",") : "—"}</td>
                <td className="px-3 py-2">
                  {i.decisao ? <><Pill tone={DECISAO[i.decisao].tone}>{DECISAO[i.decisao].t}</Pill><div className="mt-0.5 text-[11px] text-zinc-500">{i.dica}</div></> : null}
                  {i.subir_para ? <button onClick={() => pedir({ acao: "duplicar", id: i.id, nivel: "ad", para: i.subir_para!, nome: i.nome })} className="text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-300">Copiar pra Validados</button> : null}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs font-medium text-blue-700 dark:text-blue-300">
                    <button className="hover:underline" onClick={() => pedir({ acao: "status", id: i.id, nivel: i.nivel, ligar: !i.ligado })}>{i.ligado ? "Pausar" : "Ativar"}</button>
                    {i.orcamento != null ? <button className="hover:underline" onClick={() => setAbrir({ tipo: "orcamento", item: i })}>Orçamento</button> : null}
                    <button className="hover:underline" title={i.nivel === "adset" ? "Cria um conjunto igual, com as mudanças que você quiser" : undefined} onClick={() => (i.nivel === "adset" ? onCriar({ onde: "duplicar", conjunto: i.id, nome: i.nome }) : setAbrir({ tipo: "duplicar", item: i }))}>Duplicar</button>
                    <button className="hover:underline" onClick={() => setAbrir({ tipo: "editar", item: i })}>Editar</button>
                    {i.nivel === "adset" ? <button className="hover:underline" onClick={() => onCriar({ onde: "conjunto", conjunto: i.id, nome: i.nome })}>+ Anúncio</button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {abrir ? <Formulario {...abrir} onFechar={fechar} onPedir={pedir} /> : null}
      {pedido ? (
        <Confirmar
          conta={conta}
          pedido={pedido}
          onFechar={cancelar}
          onFeito={(r) => {
            setPedido(null);
            setOk(`Feito: ${r}`);
            setVersao((v) => v + 1);
          }}
        />
      ) : null}
    </>
  );
}

function Formulario({ tipo, item, onFechar, onPedir }: { tipo: "orcamento" | "duplicar" | "editar"; item: Item; onFechar: () => void; onPedir: (p: Pedido) => void }) {
  const [valor, setValor] = useState(String(item.orcamento ?? ""));
  const [nome, setNome] = useState(item.nome);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [semAnuncios, setSemAnuncios] = useState(false);
  const base = { id: item.id, nivel: item.nivel };
  const variar = (p: number) => setValor((((item.orcamento ?? 0) * (100 + p)) / 100).toFixed(2));
  return (
    <Janela titulo={`${tipo === "orcamento" ? "Orçamento" : tipo === "duplicar" ? "Duplicar" : "Editar"}: ${item.nome}`} onFechar={onFechar}>
      {tipo === "orcamento" ? (
        <Campo label={`Novo orçamento ${item.orcamento_tipo === "total" ? "total" : "por dia"}`}>
          <div className="flex gap-2">
            <input type="number" min={1} step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} className={`${campo} w-32`} autoFocus />
            <Btn onClick={() => variar(-20)}>−20%</Btn>
            <Btn onClick={() => variar(20)}>+20%</Btn>
          </div>
        </Campo>
      ) : (
        <Campo label="Nome"><input value={nome} onChange={(e) => setNome(e.target.value)} className={campo} autoFocus /></Campo>
      )}
      {tipo === "duplicar" && item.nivel !== "ad" ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={semAnuncios} onChange={(e) => setSemAnuncios(e.target.checked)} /> Copiar sem os anúncios</label>
      ) : null}
      {tipo === "editar" && item.nivel === "adset" ? (
        <>
          <div className="flex gap-3">
            <Campo label="Novo início (opcional)"><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} className={campo} /></Campo>
            <Campo label="Novo fim (opcional)" dica={item.fim ? `Hoje: ${item.fim.split("-").reverse().join("/")}` : undefined}><input type="date" value={fim} onChange={(e) => setFim(e.target.value)} className={campo} /></Campo>
          </div>
          <div><Btn small title="Tira públicos personalizados, exclusões e interesses" onClick={() => onPedir({ ...base, acao: "publico_aberto" })}>Abrir público</Btn></div>
        </>
      ) : null}
      <div className="flex justify-end gap-2">
        <Btn onClick={onFechar}>Cancelar</Btn>
        <Btn
          primary
          onClick={() =>
            onPedir(tipo === "orcamento" ? { ...base, acao: "orcamento", valor: Number(valor) } : tipo === "duplicar" ? { ...base, acao: "duplicar", nome, sem_anuncios: semAnuncios } : { ...base, acao: "editar", nome, inicio, fim })
          }
        >
          Continuar
        </Btn>
      </div>
    </Janela>
  );
}
