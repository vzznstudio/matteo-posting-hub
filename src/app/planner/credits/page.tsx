import { Shell } from "@/components/Shell";
import { PlannerClient } from "@/components/PlannerClient";
import { getPlannerData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function CreditsPlannerPage() {
  return (
    <Shell>
      <PlannerClient view="credits" {...await getPlannerData()} />
    </Shell>
  );
}
