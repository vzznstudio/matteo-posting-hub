// Background jobs inside the single Node server: recycle-bin cleanup hourly, publish-status sync every 5 minutes,
// and the weekly research job for Claude on the VPS.
import { runCleanup } from "./lib/cleanup";
import { syncStatuses } from "./lib/publish";
import { runStories } from "./lib/stories";
import { ensureWeeklyResearch } from "./lib/jobs-db";
import { ensureWeeklyPlan, releaseJobs, runDaily } from "./lib/plan";
import { runCarousels } from "./lib/carousels";
import { runDriveBatches } from "./lib/driveBatch";
import { readStats } from "./lib/statsData";

const safe = (fn: () => Promise<unknown>, label: string) => () =>
  fn().catch((e) => console.error(`[${label}]`, (e as Error).message));

if (process.env.DATABASE_URL) {
  setInterval(safe(runCleanup, "cleanup"), 60 * 60 * 1000);
  setInterval(safe(syncStatuses, "status-sync"), 5 * 60 * 1000);
  setInterval(safe(runStories, "stories"), 2 * 60 * 1000); // a story after every Instagram post
  setTimeout(safe(runCleanup, "cleanup"), 30_000);
  setInterval(safe(readStats, "stats"), 15 * 60 * 1000); // every morning: views and likes of our posts, a batch at a time
  setTimeout(safe(readStats, "stats"), 120_000);
  setInterval(safe(ensureWeeklyResearch, "research"), 10 * 60 * 1000); // queues Sunday's research run
  setTimeout(safe(ensureWeeklyResearch, "research"), 60_000);
  setInterval(safe(ensureWeeklyPlan, "plan"), 60 * 60 * 1000); // Sunday evening: plan next week from the picks
  setInterval(safe(releaseJobs, "release"), 10 * 60 * 1000); // with "Make videos" on: planned reels become video jobs
  setInterval(safe(runDaily, "autopilot"), 10 * 60 * 1000); // autopilot: daily research, pick, plan today, make
  setTimeout(safe(runDaily, "autopilot"), 90_000);
  setInterval(safe(runDriveBatches, "drive"), 3 * 60 * 1000); // Drive folders booked in chat: one reel at a time
  setInterval(safe(runCarousels, "carousels"), 10 * 60 * 1000); // every evening: the next day's carousels
  setTimeout(safe(runCarousels, "carousels"), 100_000);
}
