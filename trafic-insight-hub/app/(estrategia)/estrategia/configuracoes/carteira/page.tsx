import { PageHeader } from "@/components/estrategia/shell";
import { AtualizacaoCarteira } from "@/components/estrategia/atualizacao-carteira";

export default function CarteiraConfigPage() {
  return (
    <div className="flex flex-col">
      <PageHeader noFilter title="Carteira" sub="Histórico de métricas e prioridades das contas" />
      <AtualizacaoCarteira />
    </div>
  );
}
