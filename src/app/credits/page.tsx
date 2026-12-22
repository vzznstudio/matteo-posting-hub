import { Shell } from "@/components/Shell";
import { CreditsClient } from "@/components/CreditsClient";
import { getCreditWeeks } from "@/lib/credits";
import { getSettings } from "@/lib/db";
import { cleanHiggsfield } from "@/lib/higgsfield";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function CreditsPage() {
  const [weeks, s] = await Promise.all([getCreditWeeks(), getSettings()]);
  return (
    <Shell>
      <AutoRefresh />
      <CreditsClient weeks={weeks} higgsfield={cleanHiggsfield(s.higgsfield)} />
    </Shell>
  );
}
