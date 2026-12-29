"use client";

import { useCallback, useEffect, useState } from "react";
import { Btn } from "@/components/estrategia/ui";
import { api, area, Erro, Janela, Ok } from "@/components/hype/meta/base";

// Pente fino na hora: mostra a mensagem e só manda se você clicar.
export function PenteFino({ onFechar }: { onFechar: () => void }) {
  const [d, setD] = useState<{ texto: string; ultimo: string | null; resultado: string | null } | null>(null);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    let vivo = true;
    api<{ texto: string; ultimo: string | null; resultado: string | null }>("/api/hype/meta/pente-fino").then((x) => vivo && setD(x)).catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, []);
  const fechar = useCallback(() => onFechar(), [onFechar]);
  async function enviar() {
    setEnviando(true);
    setErro("");
    try {
      const r = await api<{ ok: boolean; resultado: string }>("/api/hype/meta/pente-fino", { texto: d!.texto });
      if (r.ok) setOk(r.resultado);
      else setErro(r.resultado);
    } catch (e) {
      setErro((e as Error).message);
    }
    setEnviando(false);
  }
  return (
    <Janela titulo="Pente fino" onFechar={fechar}>
      {d ? <textarea readOnly rows={18} value={d.texto} aria-label="Mensagem do pente fino" className={area} /> : erro ? null : <p className="text-sm text-zinc-500">Conferindo todas as contas…</p>}
      {d?.ultimo ? <p className="text-[11px] text-zinc-500">Último automático: {d.ultimo.split("-").reverse().join("/")} · {d.resultado}</p> : null}
      <Erro>{erro}</Erro>
      <Ok>{ok}</Ok>
      <div className="flex justify-end gap-2">
        <Btn onClick={fechar}>Fechar</Btn>
        <Btn primary onClick={() => void enviar()} disabled={!d || enviando || !!ok}>{enviando ? "Enviando…" : "Enviar no WhatsApp agora"}</Btn>
      </div>
    </Janela>
  );
}
