import { Btn, Card } from "@/components/estrategia/ui";
import { Erro } from "@/components/hype/meta/base";
import type { Criados } from "@/lib/hype/meta-gestor";

export interface Feito {
  criados: Criados;
  erro_meta: string | null;
  parcial: boolean;
}

// O que a Meta aceitou (antes de criar) e o que foi criado (depois). Usado no modo manual e no modo com IA.
export function Previa({ linhas, avisos, onCriar }: { linhas: string[]; avisos: string[]; onCriar: () => void }) {
  return (
    <Card className="flex flex-col gap-3 border-blue-500/50 p-4">
      <h2 className="text-sm font-semibold">A Meta aceitou. Vai ser criado:</h2>
      <p className="text-sm break-words whitespace-pre-wrap">{linhas.join("\n")}</p>
      {avisos.map((x) => <p key={x} className="text-sm font-medium text-amber-700 dark:text-amber-300">{x}</p>)}
      <p className="text-xs text-zinc-500">{linhas.some((l) => l.includes("JÁ NASCE ATIVO")) ? "Os anúncios marcados já começam a rodar; o resto nasce pausado." : "Tudo nasce pausado. Pra ligar, use a aba Desempenho com \"Mostrar pausados\"."}</p>
      <div><Btn primary onClick={onCriar}>Criar na Meta</Btn></div>
    </Card>
  );
}

export function Resultado({ conta, feito }: { conta: string; feito: Feito }) {
  return (
    <Card className="flex flex-col gap-2 p-4 text-sm">
      {feito.erro_meta ? <Erro>{feito.parcial ? "Parou no meio: " : "Nada foi criado: "}{feito.erro_meta}</Erro> : <p className="font-semibold text-emerald-700 dark:text-emerald-400">Criado.</p>}
      {feito.criados.campanha && (feito.parcial || !feito.erro_meta) ? (
        <p>
          {feito.criados.conjuntos.length} conjunto(s) e {feito.criados.anuncios.length} anúncio(s).{" "}
          <a className="text-blue-700 hover:underline dark:text-blue-300" target="_blank" rel="noreferrer" href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${conta}&selected_campaign_ids=${feito.criados.campanha}`}>Conferir no Gerenciador ↗</a>
        </p>
      ) : null}
      {feito.parcial ? <p className="text-amber-700 dark:text-amber-300">Antes de criar de novo, apague ou complete o que já entrou, pra não duplicar.</p> : null}
    </Card>
  );
}
