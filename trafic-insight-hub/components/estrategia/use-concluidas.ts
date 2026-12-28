"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { calendarSP } from "@/lib/estrategia/calc";
import type { Motivo } from "@/lib/estrategia/resumo";

// Dez/2026: "Concluir" do Resolver agora (Início). Fica no Supabase (user_ui_prefs), então vale em qualquer navegador e no
// celular. Só vale no dia: na virada a lista começa limpa. Guarda os motivos concluídos; se a conta ganhar OUTRO motivo no
// mesmo dia, ela volta pra lista.
export interface Concluida {
  motivos: Motivo[];
  at: number;
}
type Contas = Record<string, Concluida>;
const URL_PREF = "/api/estrategia/prefs";
const KEY = "resolver_concluidas";

async function ler(): Promise<Contas> {
  const d = await fetch(`${URL_PREF}?key=${KEY}`, { cache: "no-store" }).then((r) => r.json());
  if (d.error) throw new Error(d.error);
  const v = d.value as { dia?: string; contas?: Contas } | null;
  return v?.dia === calendarSP().today && v.contas ? v.contas : {};
}
const aplicar = (atual: Contas, id: string, c: Concluida | null): Contas => {
  const n = { ...atual };
  if (c) n[id] = c;
  else delete n[id];
  return n;
};

export function useConcluidas(recarregarEm: number | null) {
  const [guardado, setGuardado] = useState<{ dia: string; contas: Contas }>({ dia: "", contas: {} });
  const [erro, setErro] = useState<string | null>(null);
  const fila = useRef<Promise<void>>(Promise.resolve()); // grava um clique por vez, sem um apagar o outro
  const pendentes = useRef(0);

  const buscar = useCallback(async () => {
    try {
      const contas = await ler();
      if (pendentes.current === 0) setGuardado({ dia: calendarSP().today, contas });
    } catch (e) {
      setErro(`Não deu pra carregar as concluídas: ${(e as Error).message}`);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o estado só muda depois da resposta do servidor
    void buscar();
  }, [buscar, recarregarEm]);

  const mudar = useCallback(
    (id: string, c: Concluida | null) => {
      const dia = calendarSP().today;
      setErro(null);
      setGuardado((g) => ({ dia, contas: aplicar(g.dia === dia ? g.contas : {}, id, c) })); // some da lista na hora
      pendentes.current++;
      fila.current = fila.current.then(async () => {
        let falhou: string | null = null;
        try {
          const contas = aplicar(await ler(), id, c); // relê antes: pode ter mudado no celular ou em outra aba
          const d = await fetch(URL_PREF, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key: KEY, value: { dia, contas } }),
          }).then((r) => r.json());
          if (d.error) throw new Error(d.error);
        } catch (e) {
          falhou = (e as Error).message;
        }
        pendentes.current--;
        if (falhou) {
          await buscar(); // volta pro que está salvo de verdade
          setErro(`Não salvou, tente de novo: ${falhou}`);
        }
      });
    },
    [buscar],
  );

  return { contas: guardado.dia === calendarSP().today ? guardado.contas : {}, erro, mudar };
}
