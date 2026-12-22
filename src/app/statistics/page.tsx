import { Shell } from "@/components/Shell";
import { StatisticsClient } from "@/components/StatisticsClient";
import { getStatistics } from "@/lib/statsData";

export const dynamic = "force-dynamic";

export default async function StatisticsPage() {
  const data = await getStatistics();
  return (
    <Shell>
      <StatisticsClient {...data} />
    </Shell>
  );
}
