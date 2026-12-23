import { Shell } from "@/components/Shell";
import { AutoRefresh } from "@/components/AutoRefresh";
import { ManualPlanner } from "@/components/ManualPlanner";
import { getManualPosts } from "@/lib/manualPosts";

export const dynamic = "force-dynamic";

export default async function ManualPlannerPage() {
  return (
    <Shell>
      <AutoRefresh />
      <ManualPlanner {...await getManualPosts()} />
    </Shell>
  );
}
