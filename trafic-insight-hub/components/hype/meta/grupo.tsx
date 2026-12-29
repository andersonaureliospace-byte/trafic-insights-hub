"use client";

import { useState } from "react";
import { Btn } from "@/components/estrategia/ui";
import { api, campo, Erro } from "@/components/hype/meta/base";

// Escolher um grupo do WhatsApp do Hub (ou digitar um número, quando `numero`).
export function EscolherGrupo({ valor, nome, onMudar, numero }: { valor: string; nome?: string; onMudar: (id: string, nome: string) => void; numero?: boolean }) {
  const [grupos, setGrupos] = useState<Array<{ id: string; name: string }> | null>(null);
  const [filtro, setFiltro] = useState("");
  const [erro, setErro] = useState("");
  const [buscando, setBuscando] = useState(false);
  async function buscar() {
    setBuscando(true);
    setErro("");
    try {
      setGrupos((await api<{ groups: Array<{ id: string; name: string }> }>("/api/whatsapp/groups", {})).groups);
    } catch (e) {
      setErro((e as Error).message);
    }
    setBuscando(false);
  }
  const grupo = valor.endsWith("@g.us");
  const achados = grupos?.filter((g) => g.name.toLowerCase().includes(filtro.toLowerCase())).slice(0, 60);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {grupo ? <span className="text-sm text-zinc-900 dark:text-zinc-100">Grupo: {nome || valor}</span> : numero ? <input value={valor} onChange={(e) => onMudar(e.target.value, "")} placeholder="63 99999-0000" aria-label="Número do cliente" className={`${campo} w-44`} /> : <span className="text-sm">Nenhum grupo</span>}
        <Btn small onClick={() => void buscar()} disabled={buscando}>{buscando ? "Buscando…" : "Escolher grupo"}</Btn>
        {grupo ? <Btn small onClick={() => onMudar("", "")}>Tirar</Btn> : null}
      </div>
      <Erro>{erro}</Erro>
      {achados ? (
        <div className="flex flex-col gap-1.5">
          <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar grupo pelo nome" aria-label="Buscar grupo" className={campo} />
          <div className="max-h-48 overflow-y-auto rounded-lg border border-zinc-200 dark:border-white/10">
            {achados.map((g) => (
              <button key={g.id} type="button" onClick={() => { onMudar(g.id, g.name); setGrupos(null); }} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-white/5">{g.name}</button>
            ))}
            {!achados.length ? <p className="p-3 text-sm text-zinc-500">Nenhum grupo com esse nome.</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
