import { Shell } from "@/components/Shell";
import { QueueClient } from "@/components/QueueClient";
import { getFolders, getGroups, getPosts } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function QueuePage() {
  const [posts, groups, folders] = await Promise.all([getPosts(), getGroups(), getFolders()]);
  return (
    <Shell>
      <QueueClient posts={posts} groups={groups} folders={folders} />
    </Shell>
  );
}
