import { Shell } from "@/components/Shell";
import { Composer } from "@/components/Composer";
import { getSettings } from "@/lib/db";
import { getFolders, getGroups, getMedia } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function CreatePage() {
  const [groups, folders, library, settings] = await Promise.all([getGroups(), getFolders(), getMedia(false), getSettings()]);
  return (
    <Shell>
      <Composer groups={groups} folders={folders} library={library} defaultTime={settings.defaultPostTime} />
    </Shell>
  );
}
