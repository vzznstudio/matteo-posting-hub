import { Shell } from "@/components/Shell";
import { PlannerClient } from "@/components/PlannerClient";
import { getPlannerData } from "@/lib/queries";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function PostPlannerPage() {
  return (
    <Shell>
      <AutoRefresh />
      <PlannerClient view="posts" {...await getPlannerData()} />
    </Shell>
  );
}
