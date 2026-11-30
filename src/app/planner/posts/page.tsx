import { Shell } from "@/components/Shell";
import { PlannerClient } from "@/components/PlannerClient";
import { getPlannerData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function PostPlannerPage() {
  return (
    <Shell>
      <PlannerClient view="posts" {...await getPlannerData()} />
    </Shell>
  );
}
