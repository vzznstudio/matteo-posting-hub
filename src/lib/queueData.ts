import "server-only";
import { db } from "./db";
import { unusable } from "./plan";
import { buildQueue, type NicheQueueDTO } from "./reelQueue";
import { byPlatform, mediaUrl } from "./types";
import type { WeekPlanDTO } from "./week";

/** Every reference group's picked reels, with where each one has been posted and where it still goes. */
export async function getReelQueue(plan: WeekPlanDTO): Promise<NicheQueueDTO[]> {
  const [rgs, groups, assignments, bad] = await Promise.all([
    db.referenceGroup.findMany({ select: { name: true } }),
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, mix: true, accounts: { select: { account: { select: { active: true } } } } } }),
    db.assignment.findMany(),
    unusable(),
  ]);
  const used = [...new Set(assignments.filter((a) => a.status !== "queued").map((a) => a.referenceId))];
  const [refs, posts, jobs] = await Promise.all([
    db.reference.findMany({ where: { OR: [{ status: "selected" }, { id: { in: used } }] } }),
    db.post.findMany({
      where: { id: { in: assignments.map((a) => a.postId).filter((x): x is string => !!x) } },
      select: { id: true, status: true, enabled: true, scheduledAt: true, targets: { select: { enabled: true, status: true, url: true, postedAt: true, account: { select: { platform: true } } } } },
    }),
    db.job.findMany({ where: { id: { in: assignments.map((a) => a.jobId).filter((x): x is string => !!x) } }, select: { id: true, status: true } }),
  ]);
  const thumbs = new Map((await db.media.findMany({ where: { id: { in: refs.map((r) => r.thumbMediaId).filter((x): x is string => !!x) } }, select: { id: true, fileName: true } })).map((m) => [m.id, mediaUrl(m.id, m.fileName)]));
  return buildQueue({
    refs: refs.map((r) => ({ id: r.id, num: r.num, niche: r.niche, url: r.url, handle: r.handle, views: r.views, score: r.score, summary: r.summary || r.caption, thumbUrl: r.thumbMediaId ? thumbs.get(r.thumbMediaId) ?? null : null, status: r.status })),
    groups: groups.map((g) => ({
      id: g.id, name: g.name, planned: plan.groups.some((x) => x.id === g.id),
      on: g.accounts.some((a) => a.account.active), // an account switched off in Setup gets nothing
      mix: g.mix.map((m) => ({ rg: m.referenceGroup, weight: m.weight })),
      openSlots: plan.cells.filter((c) => c.groupId === g.id && c.open).length,
    })),
    assignments,
    posts: new Map(posts.map((p) => [p.id, { ...p, targets: p.targets.map((t) => ({ platform: t.account.platform, enabled: t.enabled, status: t.status, url: t.url, postedAt: t.postedAt })).sort(byPlatform) }])),
    jobs: new Map(jobs.map((j) => [j.id, j.status])),
    bad, start: new Date(plan.week.start), end: new Date(plan.week.end),
  }, rgs.map((r) => r.name));
}
