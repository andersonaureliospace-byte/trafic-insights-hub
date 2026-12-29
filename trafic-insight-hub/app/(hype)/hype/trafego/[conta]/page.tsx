import { ContaMeta } from "@/components/hype/meta/conta";

export default async function ContaMetaPage({ params, searchParams }: { params: Promise<{ conta: string }>; searchParams: Promise<{ criar?: string }> }) {
  return <ContaMeta conta={(await params).conta} criar={(await searchParams).criar === "1"} />;
}
