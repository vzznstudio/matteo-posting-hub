import { Shell } from "@/components/Shell";
import { CharactersClient } from "@/components/CharactersClient";
import { getFolders, getGroups } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function CharactersPage() {
  const [groups, folders] = await Promise.all([getGroups(), getFolders()]);
  return (
    <Shell>
      <CharactersClient groups={groups} folders={folders} />
    </Shell>
  );
}
