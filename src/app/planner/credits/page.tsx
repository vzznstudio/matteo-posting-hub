import { Shell } from "@/components/Shell";
import { PlannerClient } from "@/components/PlannerClient";
import { getPlannerData } from "@/lib/queries";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function CreditsPlannerPage() {
  return (
    <Shell>
      <AutoRefresh />
      <PlannerClient view="credits" {...await getPlannerData()} />
    </Shell>
  );
}
