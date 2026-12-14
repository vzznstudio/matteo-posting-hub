import { Shell } from "@/components/Shell";
import { CreditsClient } from "@/components/CreditsClient";
import { getCreditWeeks } from "@/lib/credits";

export const dynamic = "force-dynamic";

export default async function CreditsPage() {
  return (
    <Shell>
      <CreditsClient weeks={await getCreditWeeks()} />
    </Shell>
  );
}
