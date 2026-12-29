"use client";

import { useState } from "react";
import { Btn, Card } from "@/components/estrategia/ui";
import { api, area, campo, Campo, Erro, Ok } from "@/components/hype/meta/base";
import { EscolherGrupo } from "@/components/hype/meta/grupo";
import type { Ficha } from "@/components/hype/meta/conta";

export function Relatorio({ ficha }: { ficha: Ficha }) {
  const [dias, setDias] = useState("7");
  const [texto, setTexto] = useState("");
  const [destino, setDestino] = useState(ficha.extra.destino_relatorio);
  const [nome, setNome] = useState(ficha.extra.destino_nome);
  const [fase, setFase] = useState<"" | "gerando" | "confirmar" | "enviando">("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  async function gerar() {
    setFase("gerando");
    setErro("");
    setOk("");
    try {
      setTexto((await api<{ texto: string }>(`/api/hype/meta/relatorio?conta=${ficha.conta_id}&dias=${dias}`)).texto);
    } catch (e) {
      setErro((e as Error).message);
    }
    setFase("");
  }
  async function enviar() {
    setFase("enviando");
    setErro("");
    try {
      await api("/api/hype/meta/relatorio", { conta: ficha.conta_id, destino, texto });
      setOk("Relatório enviado.");
      // guarda o destino pra próxima vez
      await api("/api/hype/meta/conta", { conta: ficha.conta_id, destino_relatorio: destino, destino_nome: nome }, "PUT").catch(() => {});
    } catch (e) {
      setErro((e as Error).message);
    }
    setFase("");
  }
  return (
    <Card className="flex max-w-3xl flex-col gap-3 p-4">
      <div className="flex flex-wrap items-end gap-2">
        <Campo label="Últimos dias (sem contar hoje)"><input type="number" min={1} max={90} value={dias} onChange={(e) => setDias(e.target.value)} className={`${campo} w-28`} /></Campo>
        <Btn primary onClick={() => void gerar()} disabled={!!fase}>{fase === "gerando" ? "Gerando…" : "Gerar relatório"}</Btn>
      </div>
      {texto ? (
        <>
          <Campo label="Texto (pode editar antes de mandar)"><textarea rows={18} value={texto} onChange={(e) => { setTexto(e.target.value); setFase(""); }} className={area} /></Campo>
          <Campo label="Mandar pra"><EscolherGrupo numero valor={destino} nome={nome} onMudar={(d, n) => { setDestino(d); setNome(n); setFase(""); }} /></Campo>
          <div className="flex flex-wrap items-center gap-2">
            <Btn onClick={() => void navigator.clipboard.writeText(texto).then(() => setOk("Texto copiado."))}>Copiar</Btn>
            {fase === "confirmar" || fase === "enviando" ? (
              <>
                <Btn primary onClick={() => void enviar()} disabled={fase === "enviando"}>{fase === "enviando" ? "Enviando…" : `Confirmar envio pra ${nome || destino}`}</Btn>
                <Btn onClick={() => setFase("")} disabled={fase === "enviando"}>Cancelar</Btn>
              </>
            ) : <Btn primary onClick={() => { setOk(""); setFase("confirmar"); }} disabled={!destino || !!fase}>Enviar no WhatsApp</Btn>}
          </div>
        </>
      ) : null}
      <Erro>{erro}</Erro>
      <Ok>{ok}</Ok>
    </Card>
  );
}
