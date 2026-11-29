import { CrmBoard } from "@/components/crm/crm-board";
import { HypeHeader } from "@/components/hype/shell";

// Etapa 372: CRM dos clientes da HYPE (o CRM antigo, reaproveitado). Cada cliente = uma instância, com link público.
export default function HypeCrmPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HypeHeader title="CRM" sub="Leads dos sites dos clientes · cada cliente tem o próprio funil e um link público pra acompanhar" />
      <div className="p-4 lg:p-6">
        <CrmBoard />
      </div>
    </div>
  );
}
