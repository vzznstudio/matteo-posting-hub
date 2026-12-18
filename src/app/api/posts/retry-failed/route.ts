import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { retryFailed } from "@/lib/publish";

const GAP_MS = 150_000; // one post every 2.5 minutes, so Meta doesn't see a burst
let running = false; // one sweep at a time (the hub runs as one process)

/** Posts of the last 14 days with a failed channel (switched on), oldest first. */
const failedPosts = () =>
  db.post.findMany({
    where: { enabled: true, scheduledAt: { gte: new Date(Date.now() - 14 * 864e5) }, targets: { some: { enabled: true, status: "failed" } } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, _count: { select: { targets: { where: { enabled: true, status: "failed" } } } } },
  });

// Queue › "Retry all failed": sends every failed channel again, one post at a time with a gap. Answers at once; the sweep runs on.
export async function POST() {
  if (running) return NextResponse.json({ error: "Already retrying: wait for the current round to finish" }, { status: 409 });
  const posts = await failedPosts();
  if (!posts.length) return NextResponse.json({ posts: 0, channels: 0, minutes: 0 });
  running = true;
  const channels = posts.reduce((n, p) => n + p._count.targets, 0);
  await log("info", "queue", `Retrying all failed: ${channels} channels on ${posts.length} posts, one post every ${GAP_MS / 60_000} minutes`);
  void (async () => {
    try {
      for (const [i, p] of posts.entries()) {
        if (i) await new Promise((r) => setTimeout(r, GAP_MS));
        await retryFailed(p.id).catch((e) => log("error", "queue", `Retry all failed: ${(e as Error).message}`, p.id));
      }
      await log("info", "queue", `Retry all failed: done (${posts.length} posts sent again)`);
    } finally {
      running = false;
    }
  })();
  return NextResponse.json({ posts: posts.length, channels, minutes: Math.ceil(((posts.length - 1) * GAP_MS) / 60_000) });
}
