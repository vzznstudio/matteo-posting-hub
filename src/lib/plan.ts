// The weekly fill: reels picked "This week" go into the queue of every character (posting group) in their
// reference group; each week a character's Planner slots are filled from its queues by its mix weights.
// Unmade plans roll back to the front of the queue. Videos are only made when Settings.makeVideos is on.
import { db, getSettings } from "./db";
import { log } from "./log";
import { cleanPlanner } from "./planner";
import { generationDue, groupSlots, interleave, localDate, localToUtc, MIN_LEAD_H, plannedGroupIds, quotas, weekStart } from "./pipeline";

const WINDOW_WEEKS = 4; // fairness looks back this far

/** Every picked reel is in the queue of every character of its reference group; unpicked ones leave the queues. */
export async function syncQueues() {
  const [refs, mixes, existing] = await Promise.all([
    db.reference.findMany({ where: { status: "selected" }, select: { id: true, niche: true } }),
    db.groupMix.findMany({ where: { weight: { gt: 0 } } }),
    db.assignment.findMany({ select: { id: true, groupId: true, referenceId: true, referenceGroup: true, status: true } }),
  ]);
  const have = new Set(existing.map((a) => `${a.groupId}:${a.referenceId}`));
  const add = refs.flatMap((r) => mixes.filter((m) => m.referenceGroup === r.niche && !have.has(`${m.groupId}:${r.id}`))
    .map((m) => ({ groupId: m.groupId, referenceId: r.id, referenceGroup: r.niche })));
  if (add.length) await db.assignment.createMany({ data: add, skipDuplicates: true });
  // Still only queued, but no longer picked, or the character left that reference group: out of the queue.
  const picked = new Set(refs.map((r) => r.id));
  const member = new Set(mixes.map((m) => `${m.groupId}:${m.referenceGroup}`));
  const drop = existing.filter((a) => a.status === "queued" && (!picked.has(a.referenceId) || !member.has(`${a.groupId}:${a.referenceGroup}`))).map((a) => a.id);
  if (drop.length) await db.assignment.deleteMany({ where: { id: { in: drop } } });
  return { added: add.length, dropped: drop.length };
}

/** Planned for a time that has passed and not made (no video job, or it failed): back to the front of the queue. */
export async function rollOver(now = new Date()) {
  const stale = await db.assignment.findMany({ where: { status: "planned", slotAt: { lt: now } } });
  const jobs = new Map((await db.job.findMany({ where: { id: { in: stale.map((a) => a.jobId).filter((x): x is string => !!x) } } })).map((j) => [j.id, j]));
  let n = 0;
  for (const a of stale) {
    const j = a.jobId ? jobs.get(a.jobId) : null;
    if (j && ["queued", "running", "deferred", "review"].includes(j.status)) continue; // being made or awaiting approval: it posts a little late
    await db.assignment.update({ where: { id: a.id }, data: { status: "queued", slotAt: null, jobId: null, rolled: { increment: 1 } } });
    n++;
  }
  return n;
}

export type GroupPlan = { groupId: string; name: string; note?: string; slots: number; planned: Record<string, number>; unfilled: number; short: Record<string, number> };

/**
 * Fill one week's free Planner slots for every character with a mix. `offset` 0 = this week, 1 = next.
 * Idempotent: slots already planned or holding a post stay; only free ones are filled.
 */
export async function planWeek(offset = 1, now = new Date()) {
  await syncQueues();
  await rollOver(now);
  const s = await getSettings();
  const tz = s.timezone;
  const planner = cleanPlanner(s.planner);
  const [groups, folders, mixes] = await Promise.all([
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, folderId: true } }),
    db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } }),
    db.groupMix.findMany({ where: { weight: { gt: 0 } } }),
  ]);
  const planned = plannedGroupIds(groups, folders.map((f) => f.id), planner);
  const w = weekStart(now, tz, offset), w0 = weekStart(now, tz, offset - (WINDOW_WEEKS - 1));
  const start = localToUtc(w.y, w.m, w.d, 0, tz), end = localToUtc(w.y, w.m, w.d + 7, 0, tz), windowStart = localToUtc(w0.y, w0.m, w0.d, 0, tz);
  const out: GroupPlan[] = [];

  for (const g of groups) {
    const mix = mixes.filter((m) => m.groupId === g.id);
    if (!mix.length) continue;
    if (!planned.includes(g.id)) {
      out.push({ groupId: g.id, name: g.name, note: "not in the Planner's posting plan (planned folder, not manual, posts a week above 0)", slots: 0, planned: {}, unfilled: 0, short: {} });
      continue;
    }
    const all = groupSlots(g.id, planned, planner, tz, now, offset + 1).filter((t) => t >= start && t < end);
    const [mine, posts] = await Promise.all([
      db.assignment.findMany({ where: { groupId: g.id, status: { in: ["planned", "made"] }, slotAt: { gte: windowStart, lt: end } } }),
      db.post.findMany({ where: { groupId: g.id, scheduledAt: { gte: start, lt: end } }, select: { scheduledAt: true } }),
    ]);
    const taken = new Set([...mine.filter((a) => a.slotAt! >= start).map((a) => a.slotAt!.getTime()), ...posts.map((p) => p.scheduledAt!.getTime())]);
    const free = all.filter((t) => !taken.has(t.getTime()) && t.getTime() >= now.getTime() + MIN_LEAD_H * 3600_000);
    const got = (rg: string) => mine.filter((a) => a.referenceGroup === rg).length;
    const q = quotas(free.length, mix.map((m) => ({ rg: m.referenceGroup, weight: m.weight, got: got(m.referenceGroup) })), mine.length);

    const byRg: Record<string, { id: string }[]> = {};
    const short: Record<string, number> = {};
    for (const m of mix) {
      const want = q[m.referenceGroup] ?? 0;
      if (!want) continue;
      const queue = await db.assignment.findMany({ where: { groupId: g.id, referenceGroup: m.referenceGroup, status: "queued" }, select: { id: true, referenceId: true, rolled: true, createdAt: true } });
      const views = new Map((await db.reference.findMany({ where: { id: { in: queue.map((a) => a.referenceId) } }, select: { id: true, views: true } })).map((r) => [r.id, r.views ?? 0]));
      // Rolled over first, then the most viewed, then the oldest pick.
      queue.sort((a, b) => b.rolled - a.rolled || (views.get(b.referenceId) ?? 0) - (views.get(a.referenceId) ?? 0) || a.createdAt.getTime() - b.createdAt.getTime());
      byRg[m.referenceGroup] = queue.slice(0, want);
      if (queue.length < want) short[m.referenceGroup] = want - queue.length;
    }
    const order = interleave(byRg);
    const plannedNow: Record<string, number> = {};
    for (const [i, { group, item }] of order.entries()) {
      await db.assignment.update({ where: { id: item.id }, data: { status: "planned", slotAt: free[i] } });
      plannedNow[group] = (plannedNow[group] ?? 0) + 1;
    }
    out.push({ groupId: g.id, name: g.name, slots: free.length, planned: plannedNow, unfilled: free.length - order.length, short });
  }
  const made = await releaseJobs();
  const filled = out.reduce((a, p) => a + Object.values(p.planned).reduce((x, y) => x + y, 0), 0);
  if (filled || out.some((p) => p.unfilled)) {
    await log("info", "pipeline", `Planned the week of ${start.toISOString().slice(0, 10)}: ${filled} videos across ${out.filter((p) => p.slots).length} characters, ${out.reduce((a, p) => a + p.unfilled, 0)} slots unfilled${made ? `, ${made} video jobs queued` : ""}`);
  }
  return { weekOf: start.toISOString(), groups: out, jobs: made };
}

/** With "Make videos" on: a generate job for every planned reel that has none, due on its generation day. */
export async function releaseJobs() {
  const s = await getSettings();
  if (!s.makeVideos) return 0;
  const todo = await db.assignment.findMany({ where: { status: "planned", jobId: null, slotAt: { gt: new Date() } } });
  for (const a of todo) {
    const job = await db.job.create({ data: { kind: "generate", referenceId: a.referenceId, groupId: a.groupId, slotAt: a.slotAt, dueAt: generationDue(a.slotAt!, s.timezone) } });
    await db.assignment.update({ where: { id: a.id }, data: { jobId: job.id } });
  }
  return todo.length;
}

/** Sunday from 21:00 (Italy): plan next week, after the day's picks. Called hourly; planWeek is idempotent. */
export async function ensureWeeklyPlan(now = new Date()) {
  const l = localDate(now, (await getSettings()).timezone);
  if (l.weekday !== 6 || l.minute < 21 * 60) return;
  await planWeek(1, now);
}
