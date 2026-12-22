import { db, getSettings } from "./db";
import { log } from "./log";
import { localDate } from "./pipeline";
import { postiz } from "./postiz";
import { analyse, isDue, type Analysis, type StatPost } from "./stats";
import { mediaUrl } from "./types";

// Facebook and TikTok are left out on purpose for now.
const PLATFORMS = ["instagram", "youtube"];
// Meta counts these calls with the posting ones (about 200 an hour), so a run reads one batch, slowly.
const BATCH = 40, PAUSE_MS = 2000;
const QUIET = [15 * 60 + 30, 19 * 60]; // posts go out from 16:00: nothing is read then

const mine = { status: "published", remoteId: { not: null }, account: { platform: { in: PLATFORMS }, provider: "postiz" }, post: { referenceId: { not: null } } } as const;
// Daily carousels are read too; their numbers show on the Carousels page and guide the next ideas.
const read = { ...mine, post: { OR: [{ referenceId: { not: null } }, { carouselId: { not: null } }] } };
let running = false;

/** Read views and likes of the posts made from research reels and the daily carousels, and save them with the day they were read. */
export async function readStats() {
  if (running) return 0;
  running = true;
  try {
    const tz = (await getSettings()).timezone, now = new Date(), l = localDate(now, tz);
    if (l.minute >= QUIET[0] && l.minute < QUIET[1]) return 0;
    const day = `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
    // A switched-off account is one that was taken down or disconnected: asking for its numbers only fails.
    const targets = await db.postTarget.findMany({ where: { ...read, account: { ...mine.account, active: true } }, include: { account: true, post: { select: { scheduledAt: true } } } });

    const undated = targets.filter((t) => !t.liveAt);
    if (undated.length) {
      const from = Math.min(...undated.map((t) => (t.postedAt ?? t.post.scheduledAt ?? now).getTime()));
      const { posts } = await postiz.listPosts(new Date(from - 86400_000), new Date(now.getTime() + 86400_000));
      const dates = new Map(posts.map((p) => [p.id, new Date(p.publishDate)]));
      for (const t of undated) {
        t.liveAt = dates.get(t.remoteId!) ?? t.postedAt ?? t.post.scheduledAt ?? now;
        await db.postTarget.update({ where: { id: t.id }, data: { liveAt: t.liveAt } });
      }
    }

    const due = targets.filter((t) => isDue({ liveAt: t.liveAt!, statsAt: t.statsAt }, now))
      .sort((a, b) => (a.statsAt?.getTime() ?? 0) - (b.statsAt?.getTime() ?? 0)).slice(0, BATCH);
    const failed: string[] = [];
    for (const [i, t] of due.entries()) {
      if (i) await new Promise((r) => setTimeout(r, PAUSE_MS));
      let error: string | null = null;
      try {
        const res = await postiz.postAnalytics(t.remoteId!);
        const of = (label: string) => {
          const v = Array.isArray(res) ? Number(res.find((x) => x.label === label)?.data[0]?.total ?? NaN) : NaN;
          return Number.isFinite(v) ? v : null;
        };
        const views = of("Views");
        if (views == null) error = "The platform gave no numbers";
        else {
          const data = { at: new Date(), views, reach: of("Reach"), likes: of("Likes"), comments: of("Comments"), shares: of("Shares"), saves: of("Saves") };
          await db.postStat.upsert({ where: { targetId_day: { targetId: t.id, day } }, create: { targetId: t.id, day, ...data }, update: data });
        }
      } catch (e) {
        error = (e as Error).message.slice(0, 300);
      }
      if (error) failed.push(`@${t.account.handle ?? t.account.name} (${t.account.platform}): ${error}`);
      await db.postTarget.update({ where: { id: t.id }, data: { statsAt: new Date(), statsError: error } });
    }
    if (due.length) await log(failed.length ? "warn" : "info", "stats", `Read the numbers of ${due.length - failed.length} posts${failed.length ? `; ${failed.length} gave none, first ${failed[0]}` : ""}`);
    return due.length;
  } finally {
    running = false;
  }
}

export type StatisticsDTO = Analysis & { posts: StatPost[]; lastRead: string | null; waiting: number; unreadable: string[] };

export async function getStatistics(): Promise<StatisticsDTO> {
  const targets = await db.postTarget.findMany({ where: mine, include: { account: true, post: { select: { scheduledAt: true, referenceId: true, groupId: true, group: { select: { name: true } } } } } });
  const refs = new Map((await db.reference.findMany({
    where: { id: { in: [...new Set(targets.map((t) => t.post.referenceId!))] } }, select: { id: true, num: true, niche: true, summary: true, caption: true, thumbMediaId: true },
  })).map((r) => [r.id, r]));
  const thumbs = new Map((await db.media.findMany({
    where: { id: { in: [...refs.values()].map((r) => r.thumbMediaId).filter((x): x is string => !!x) } }, select: { id: true, fileName: true },
  })).map((m) => [m.id, mediaUrl(m.id, m.fileName)]));
  type Reading = { targetId: string; at: Date; views: number; likes: number | null; comments: number | null; shares: number | null; saves: number | null; n: bigint };
  const readings = await db.$queryRaw<Reading[]>`
    SELECT * FROM (SELECT "targetId", "at", "views", "likes", "comments", "shares", "saves", row_number() OVER (PARTITION BY "targetId" ORDER BY "day" DESC) AS n FROM "PostStat") s WHERE n <= 2`;
  const latest = new Map(readings.filter((r) => Number(r.n) === 1).map((r) => [r.targetId, r]));
  const before = new Map(readings.filter((r) => Number(r.n) === 2).map((r) => [r.targetId, r]));

  const posts = targets.flatMap((t): StatPost[] => {
    const ref = refs.get(t.post.referenceId!), r = latest.get(t.id), prev = before.get(t.id);
    if (!ref || !t.post.groupId || !t.post.group) return [];
    return [{
      id: t.id, platform: t.account.platform, groupId: t.post.groupId, profile: t.post.group.name, niche: ref.niche, refNum: ref.num, summary: ref.summary || ref.caption,
      thumbUrl: ref.thumbMediaId ? thumbs.get(ref.thumbMediaId) ?? null : null, url: t.url, liveAt: (t.liveAt ?? t.postedAt ?? t.post.scheduledAt ?? new Date()).toISOString(),
      readAt: r?.at.toISOString() ?? null, views: r?.views ?? null, gained: r && prev ? r.views - prev.views : null,
      likes: r?.likes ?? null, comments: r?.comments ?? null, shares: r?.shares ?? null, saves: r?.saves ?? null,
    }];
  });
  const unread = targets.filter((t) => !latest.has(t.id));
  return {
    ...analyse(posts), posts,
    lastRead: [...latest.values()].map((r) => r.at.toISOString()).sort().at(-1) ?? null,
    waiting: unread.filter((t) => t.account.active && !t.statsError).length,
    unreadable: [...new Set(unread.filter((t) => !t.account.active || t.statsError).map((t) => `${t.post.group?.name ?? t.account.name} on ${t.account.platform === "youtube" ? "YouTube" : "Instagram"}`))].sort(),
  };
}
