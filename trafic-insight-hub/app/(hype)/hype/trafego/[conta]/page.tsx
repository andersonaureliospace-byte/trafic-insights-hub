import { ContaMeta } from "@/components/hype/meta/conta";

export default async function ContaMetaPage({ params }: { params: Promise<{ conta: string }> }) {
  return <ContaMeta conta={(await params).conta} />;
}
