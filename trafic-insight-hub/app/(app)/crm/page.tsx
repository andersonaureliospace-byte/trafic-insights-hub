import { redirect } from "next/navigation";

// Etapa 372: o CRM agora mora na HYPE (/hype/crm).
export default function CrmPage() {
  redirect("/hype/crm");
}
