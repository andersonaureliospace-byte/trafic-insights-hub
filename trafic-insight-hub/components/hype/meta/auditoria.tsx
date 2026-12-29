"use client";

import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Pill } from "@/components/estrategia/ui";
import { api, Confirmar, Erro, Ok, type Pedido } from "@/components/hype/meta/base";
import type { Achado } from "@/lib/hype/meta-contas";

const GRAU = { alta: { tone: "bad", t: "Urgente" }, media: { tone: "warn", t: "Atenção" }, leve: { tone: "off", t: "Leve" } } as const;

export function Auditoria({ conta }: { conta: string }) {
  const [d, setD] = useState<{ conjuntos: number; achados: Achado[] } | null>(null);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const rodar = useCallback(() => {
    setD(null);
    setErro("");
    api<{ conjuntos: number; achados: Achado[] }>(`/api/hype/meta/auditoria?conta=${conta}`).then(setD).catch((e: Error) => setErro(e.message));
  }, [conta]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- roda ao abrir a aba
    rodar();
  }, [rodar]);
  const cancelar = useCallback(() => setPedido(null), []);
  return (
    <>
      <div className="flex items-center gap-3 text-sm">
        <span>{d ? `${d.conjuntos} conjunto(s) ativo(s), ${d.achados.length} ponto(s) de atenção` : erro ? "" : "Auditando a conta…"}</span>
        <Btn small onClick={rodar} disabled={!d && !erro}>↻ Auditar de novo</Btn>
      </div>
      <Erro>{erro}</Erro>
      <Ok>{ok}</Ok>
      {d ? (
        <Card className="divide-y divide-zinc-100 dark:divide-white/5">
          {d.achados.length ? d.achados.map((a, n) => (
            <div key={n} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <Pill tone={GRAU[a.grau].tone}>{GRAU[a.grau].t}</Pill>
              <div className="min-w-0 flex-1"><div>{a.texto}</div><div className="text-[11px] break-words text-zinc-500">{a.onde}</div></div>
              {a.correcao && a.conjunto ? <Btn small onClick={() => setPedido({ acao: a.correcao!, id: a.conjunto!, nivel: "adset" })}>Desligar</Btn> : null}
            </div>
          )) : <p className="p-4 text-sm text-emerald-700 dark:text-emerald-400">Tudo certo nesta conta.</p>}
        </Card>
      ) : null}
      <p className="text-[11px] text-zinc-500">Confere anúncio reprovado, país inteiro sem cidade, expansão de localização, Advantage+ com raio pequeno, conjunto sem anúncio, sem impressão hoje (depois das 10h), nome de cópia e custo em 7 dias acima do limite.</p>
      {pedido ? <Confirmar conta={conta} pedido={pedido} onFechar={cancelar} onFeito={(r) => { setPedido(null); setOk(`Feito: ${r}`); rodar(); }} /> : null}
    </>
  );
}
