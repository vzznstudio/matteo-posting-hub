import { Shell } from "@/components/Shell";
import { ResearchClient } from "@/components/ResearchClient";
import { getPlanData, getResearchData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function ResearchPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const [data, plan] = await Promise.all([getResearchData(), getPlanData()]);
  const t = (["pipeline", "references", "characters", "mix", "plan"] as const).find((x) => x === tab) ?? "review";
  return (
    <Shell>
      <ResearchClient tab={t} {...data} plan={plan} />
    </Shell>
  );
}
