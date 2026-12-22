import { Shell } from "@/components/Shell";
import { ResearchClient } from "@/components/ResearchClient";
import { getFolders, getPlanData, getResearchData } from "@/lib/queries";
import { getReelQueue } from "@/lib/queueData";
import { getOutputs, getWeekPlan, getWeeks } from "@/lib/week";

export const dynamic = "force-dynamic";

export default async function ResearchPage({ searchParams }: { searchParams: Promise<{ tab?: string; week?: string }> }) {
  const { tab, week } = await searchParams;
  const [data, plan, folders, weeks, weekPlan, outputs] = await Promise.all([getResearchData(), getPlanData(), getFolders(), getWeeks(), getWeekPlan(week), getOutputs()]);
  const queues = await getReelQueue(weekPlan);
  const t = (["output", "pipeline", "references", "characters", "mix", "plan"] as const).find((x) => x === tab) ?? "review";
  return (
    <Shell>
      <ResearchClient tab={t} {...data} plan={plan} folders={folders} weeks={weeks} weekPlan={weekPlan} outputs={outputs} queues={queues} />
    </Shell>
  );
}
