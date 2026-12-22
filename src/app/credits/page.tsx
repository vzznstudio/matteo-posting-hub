import { Shell } from "@/components/Shell";
import { CreditsClient } from "@/components/CreditsClient";
import { getCreditWeeks } from "@/lib/credits";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function CreditsPage() {
  return (
    <Shell>
      <AutoRefresh />
      <CreditsClient weeks={await getCreditWeeks()} />
    </Shell>
  );
}
