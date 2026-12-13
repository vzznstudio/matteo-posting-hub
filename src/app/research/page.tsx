import { Shell } from "@/components/Shell";
import { ResearchClient } from "@/components/ResearchClient";
import { getResearchData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function ResearchPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const data = await getResearchData();
  const t = tab === "pipeline" || tab === "references" || tab === "characters" ? tab : "review";
  return (
    <Shell>
      <ResearchClient tab={t} {...data} />
    </Shell>
  );
}
