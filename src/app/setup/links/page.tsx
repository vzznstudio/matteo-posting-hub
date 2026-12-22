import { Shell } from "@/components/Shell";
import { LinksClient } from "@/components/LinksClient";
import { getAccounts } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function LinksPage() {
  return (
    <Shell>
      <LinksClient accounts={(await getAccounts()).filter((a) => !a.offPanel)} />
    </Shell>
  );
}
