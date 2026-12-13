import { Shell } from "@/components/Shell";
import { ResearchClient } from "@/components/ResearchClient";
import { getFolders, getPlanData, getResearchData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function ResearchPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const [data, plan, folders] = await Promise.all([getResearchData(), getPlanData(), getFolders()]);
  const t = (["pipeline", "references", "characters", "mix", "plan"] as const).find((x) => x === tab) ?? "review";
  return (
    <Shell>
      <ResearchClient tab={t} {...data} plan={plan} folders={folders} />
    </Shell>
  );
}
