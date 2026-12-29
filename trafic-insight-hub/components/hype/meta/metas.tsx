"use client";

import { useEffect, useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { api, campo, Campo, Erro, Ok, quando } from "@/components/hype/meta/base";
import { RESULTADOS_META } from "@/lib/hype/meta-resultados";
import type { Ficha } from "@/components/hype/meta/conta";

const s = (v: number | null) => (v == null ? "" : String(v));

export function MetasConta({ ficha, onSalvo }: { ficha: Ficha; onSalvo: () => void }) {
  const [f, setF] = useState({ ideal: s(ficha.cpa_meta), toleravel: s(ficha.extra.toleravel), gasto_minimo: s(ficha.extra.gasto_minimo), limite_custo: s(ficha.extra.limite_custo), resultado: ficha.extra.resultado });
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [acoes, setAcoes] = useState<Array<{ id: string; resumo: string; created_at: string }> | null>(null);
  useEffect(() => {
    api<{ acoes: Array<{ id: string; resumo: string; created_at: string }> }>(`/api/hype/meta/acao?conta=${ficha.conta_id}`).then((d) => setAcoes(d.acoes)).catch((e: Error) => setErro(e.message));
  }, [ficha.conta_id]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function salvar() {
    setErro("");
    setOk("");
    try {
      await api("/api/hype/meta/conta", { conta: ficha.conta_id, ...f }, "PUT");
      setOk("Metas salvas.");
      onSalvo();
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  const ideal = Number(f.ideal) || 0;
  const tol = Number(f.toleravel) || ideal * 1.2;
  const numero = (k: "ideal" | "toleravel" | "gasto_minimo" | "limite_custo", ph?: number) => <input type="number" min={0} step="0.01" value={f[k]} onChange={set(k)} placeholder={ph ? ph.toFixed(2) : ""} className={campo} />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">Metas de custo</h2>
        <Campo label="A meta vale pra"><select value={f.resultado} onChange={set("resultado")} className={campo}><option value="">Resultado principal da conta</option>{RESULTADOS_META.map((r) => <option key={r} value={r}>{r}</option>)}</select></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Custo ideal" dica="Até aqui é bom">{numero("ideal")}</Campo>
          <Campo label="Custo tolerável" dica="Vazio = ideal + 20%">{numero("toleravel", tol)}</Campo>
          <Campo label="Gasto mínimo pra decidir" dica="Vazio = 2x o tolerável">{numero("gasto_minimo", tol * 2)}</Campo>
          <Campo label="Limite da auditoria" dica="Custo em 7 dias, por conjunto">{numero("limite_custo")}</Campo>
        </div>
        <div><Btn primary onClick={() => void salvar()}>Salvar metas</Btn></div>
        <Erro>{erro}</Erro>
        <Ok>{ok}</Ok>
      </Card>
      <Card className="p-4">
        <h2 className="text-sm font-semibold">Alterações feitas pelo Hub</h2>
        {acoes?.length ? (
          <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto text-sm">{acoes.map((a) => <li key={a.id}><span className="text-[11px] text-zinc-500 tabular-nums">{quando(a.created_at)}</span><div className="break-words">{a.resumo}</div></li>)}</ul>
        ) : <p className="mt-2 text-sm text-zinc-500">{acoes ? "Nenhuma ainda." : "Carregando…"}</p>}
      </Card>
    </div>
  );
}
