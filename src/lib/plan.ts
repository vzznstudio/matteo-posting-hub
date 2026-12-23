// The weekly fill: reels picked for the pending queue go into the queue of every character (posting group) in their
// reference group; each week a character's Planner slots are filled from its queues by its mix weights.
// Unmade plans roll back to the front of the queue. Videos are only made when Settings.makeVideos is on.
import { db, getSettings } from "./db";
import { log } from "./log";
import { cleanPlanner, DEFAULT_ALLOT, postsOn, schedule } from "./planner";
import { AUTO_ACCOUNTS_PER_RUN, bestFirst, generationDue, poolDays, groupSlots, interleave, localDate, localToUtc, MIN_LEAD_H, plannedGroupIds, quotas, weekStart } from "./pipeline";
import { queueResearch } from "./jobs-db";

const WINDOW_WEEKS = 4; // fairness looks back this far
const MAX_SWAPS = 3; // a slot whose video fails gets up to 3 other reels
const REUSE_GAP_DAYS = 3; // a reel another account posted in the last 3 days is only reused when nothing fresh is left

/** Reels any account has planned or posted between `from` and `to`. */
async function recentlyUsed(from: Date, to: Date) {
  const rows = await db.assignment.findMany({ where: { status: { in: ["planned", "made"] }, slotAt: { gte: from, lt: to } }, select: { referenceId: true } });
  return new Set(rows.map((r) => r.referenceId));
}

/** Per reference group: how many days of posts its pool (picked or found reels scoring POOL_SCORE+) still covers. */
async function poolStatus(mixes: { groupId: string; referenceGroup: string; weight: number }[], planner: ReturnType<typeof cleanPlanner>) {
  const refs = await db.reference.findMany({ where: { status: { in: ["pending", "selected"] }, score: { gte: POOL_SCORE } }, select: { id: true, niche: true } });
  const used = await db.assignment.findMany({ where: { status: { in: ["planned", "made", "skipped"] } }, select: { groupId: true, referenceId: true } });
  const usedBy = new Set(used.map((a) => `${a.groupId}:${a.referenceId}`));
  const out: Record<string, number> = {};
  for (const rg of new Set(mixes.map((m) => m.referenceGroup))) {
    const pages = mixes.filter((m) => m.referenceGroup === rg).map((m) => {
      const total = mixes.filter((x) => x.groupId === m.groupId).reduce((a, x) => a + x.weight, 0) || 1;
      return { unused: refs.filter((r) => r.niche === rg && !usedBy.has(`${m.groupId}:${r.id}`)).length, perWeek: ((planner.allot[m.groupId] ?? DEFAULT_ALLOT).perWeek * m.weight) / total };
    });
    out[rg] = poolDays(pages);
  }
  return out;
}

/** Reels whose video failed and never worked for anyone (not downloadable, blocked by the video model): no account gets them again. */
export async function unusable() {
  const jobs = await db.job.findMany({ where: { kind: "generate", status: { in: ["failed", "done"] }, referenceId: { not: null } }, select: { referenceId: true, status: true } });
  const worked = new Set(jobs.filter((j) => j.status === "done").map((j) => j.referenceId));
  return new Set(jobs.filter((j) => j.status === "failed" && !worked.has(j.referenceId)).map((j) => j.referenceId));
}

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
export async function planWeek(offset = 1, now = new Date(), opts: { day?: { y: number; m: number; d: number }; leadH?: number } = {}) {
  await syncQueues();
  await rollOver(now);
  const s = await getSettings();
  const tz = s.timezone;
  const planner = cleanPlanner(s.planner);
  const [groups, folders, mixes] = await Promise.all([
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, folderId: true } }),
    db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } }),
    db.groupMix.findMany({ where: { weight: { gt: 0 } }, orderBy: { referenceGroup: "asc" } }), // a 50/50 tie goes to the first name
  ]);
  const planned = plannedGroupIds(groups, folders.map((f) => f.id), planner);
  const dayStart = opts.day && localToUtc(opts.day.y, opts.day.m, opts.day.d, 0, tz), dayEnd = opts.day && localToUtc(opts.day.y, opts.day.m, opts.day.d + 1, 0, tz);
  const lead = (opts.leadH ?? MIN_LEAD_H) * 3600_000;
  const w = weekStart(now, tz, offset), w0 = weekStart(now, tz, offset - (WINDOW_WEEKS - 1));
  const start = localToUtc(w.y, w.m, w.d, 0, tz), end = localToUtc(w.y, w.m, w.d + 7, 0, tz), windowStart = localToUtc(w0.y, w0.m, w0.d, 0, tz);
  // Reels other accounts have around these days (or got earlier in this run): two accounts get two different reels when the queue allows.
  const used = await recentlyUsed(new Date((dayStart ?? start).getTime() - REUSE_GAP_DAYS * 86400_000), dayEnd ?? end);
  const bad = await unusable();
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
      db.post.findMany({ where: { groupId: g.id, scheduledAt: { gte: start, lt: end }, referenceId: { not: null } }, select: { scheduledAt: true } }), // posts made by hand or from a Drive folder have their own plan: they never take a research slot
    ]);
    const taken = new Set([...mine.filter((a) => a.slotAt! >= start).map((a) => a.slotAt!.getTime()), ...posts.map((p) => p.scheduledAt!.getTime())]);
    const free = all.filter((t) => postsOn(planner, g.folderId, dayKey(localDate(t, tz))) && !taken.has(t.getTime()) && t.getTime() >= now.getTime() + lead && (!dayStart || (t >= dayStart && t < dayEnd!)));
    const got = (rg: string) => mine.filter((a) => a.referenceGroup === rg).length;
    const q = quotas(free.length, mix.map((m) => ({ rg: m.referenceGroup, weight: m.weight, got: got(m.referenceGroup) })), mine.length);

    const byRg: Record<string, { id: string }[]> = {};
    const short: Record<string, number> = {};
    for (const m of mix) {
      const want = q[m.referenceGroup] ?? 0;
      if (!want) continue;
      const queue = (await db.assignment.findMany({ where: { groupId: g.id, referenceGroup: m.referenceGroup, status: "queued" }, select: { id: true, referenceId: true, rolled: true, createdAt: true } })).filter((a) => !bad.has(a.referenceId));
      const refs = new Map((await db.reference.findMany({ where: { id: { in: queue.map((a) => a.referenceId) } }, select: { id: true, views: true, score: true } })).map((r) => [r.id, r]));
      // Rolled over first, then the best reel, then the oldest pick.
      queue.sort((a, b) => b.rolled - a.rolled || bestFirst(refs.get(a.referenceId), refs.get(b.referenceId)) || a.createdAt.getTime() - b.createdAt.getTime());
      const pick = [...queue.filter((a) => !used.has(a.referenceId)), ...queue.filter((a) => used.has(a.referenceId))].slice(0, want);
      for (const a of pick) used.add(a.referenceId);
      byRg[m.referenceGroup] = pick;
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

/** The "Make videos" switch. */
export async function setMakeVideos(on: boolean) {
  await getSettings();
  await db.settings.update({ where: { id: 1 }, data: { makeVideos: on } });
  let stopped = 0;
  if (!on) {
    // Off means nothing more is made: video jobs from the plan that haven't started are cancelled; the reels stay planned.
    const planned = await db.assignment.findMany({ where: { status: "planned", jobId: { not: null } }, select: { id: true, jobId: true } });
    const r = await db.job.updateMany({ where: { id: { in: planned.map((a) => a.jobId!) }, status: { in: ["queued", "deferred"] } }, data: { status: "cancelled" } });
    stopped = r.count;
    const cancelled = new Set((await db.job.findMany({ where: { id: { in: planned.map((a) => a.jobId!) }, status: "cancelled" }, select: { id: true } })).map((j) => j.id));
    await db.assignment.updateMany({ where: { id: { in: planned.filter((a) => cancelled.has(a.jobId!)).map((a) => a.id) } }, data: { jobId: null } });
  }
  await log("info", "pipeline", `Making videos from the plan turned ${on ? "on" : "off"}${stopped ? `; ${stopped} video jobs not started yet were cancelled` : ""}`);
  return { jobs: on ? await releaseJobs() : 0, stopped };
}

/** Sunday from 21:00 (Italy): plan next week, after the day's picks. Called hourly; planWeek is idempotent. Off on autopilot. */
export async function ensureWeeklyPlan(now = new Date()) {
  const s = await getSettings();
  if (s.autopilot) return;
  const l = localDate(now, s.timezone);
  if (l.weekday !== 6 || l.minute < 21 * 60) return;
  await planWeek(1, now);
}

const DONE = ["done", "failed", "cancelled"];
const RESEARCH_BREAK_MIN = 15; // between two reference groups
const POOL_SCORE = 55; // a reel at least this good counts as part of a group's pool
const POOL_DAYS = 10; // research a group only when its pool covers fewer days than this for some page
export const dayKey = (l: { y: number; m: number; d: number }) => `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;

/**
 * Autopilot (Settings.autopilot): from midnight in India the evening before (19:30 in Italy, 20:30 in summer,
 * after the day's last post) research the reference groups that the next day's Planner slots draw from, one at a
 * time with a break between them. Once the day starts in Italy, pick their best new reels (bestFirst), plan only that day's
 * slots (a different reel per character where the queue allows) and queue the videos. Finished videos are
 * scheduled at their slot without waiting for approval (finishGenerate). Called every 10 minutes; each step
 * runs once a day.
 */
export async function runDaily(now = new Date()) {
  const s = await getSettings();
  if (!s.autopilot) return;
  const tz = s.timezone;
  const l = localDate(now, tz);
  const evening = l.minute >= localDate(new Date(Date.UTC(l.y, l.m - 1, l.d, 18, 30)), tz).minute; // 18:30 UTC = midnight in India
  const t = evening ? localDate(localToUtc(l.y, l.m, l.d + 1, 12 * 60, tz), tz) : l; // the day being prepared
  const day = dayKey(t);
  if (await db.log.findFirst({ where: { area: "autopilot", message: { startsWith: `${day} planned` } } })) return;

  const planner = cleanPlanner(s.planner);
  const [groups, folders, mixes, rgs] = await Promise.all([
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, folderId: true } }),
    db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } }),
    db.groupMix.findMany({ where: { weight: { gt: 0 } } }),
    db.referenceGroup.findMany({ orderBy: { position: "asc" } }),
  ]);
  const planned = plannedGroupIds(groups, folders.map((f) => f.id), planner);
  const folderOf = new Map(groups.map((g) => [g.id, g.folderId]));
  const todays = schedule(planned, (k) => (planner.allot[k] ?? DEFAULT_ALLOT).perWeek).filter((p) => p.day === t.weekday && postsOn(planner, folderOf.get(p.key) ?? null, day));
  // How many of today's posts can come from each reference group (a character with two groups counts for both).
  const need: Record<string, number> = {};
  for (const p of todays) for (const m of mixes.filter((x) => x.groupId === p.key)) need[m.referenceGroup] = (need[m.referenceGroup] ?? 0) + 1;
  // Only groups whose pool runs low: research fills a pool, and the pages draw from it for days.
  const pool = await poolStatus(mixes, planner);
  const wanted = rgs.filter((r) => need[r.name] && r.handles.length && (pool[r.name] ?? 0) < POOL_DAYS);
  const drawn = rgs.filter((r) => need[r.name]);

  // 1. Research, once a day: the next group starts when the one before is done and Instagram had a rest.
  const jobs = (await db.job.findMany({ where: { kind: "research", createdAt: { gte: new Date(localToUtc(t.y, t.m, t.d, 0, tz).getTime() - 12 * 3600_000) } } }))
    .filter((j) => (j.payload as { daily?: string } | null)?.daily === day);
  const open = jobs.some((j) => !DONE.includes(j.status));
  const late = !evening && l.minute >= 300; // 05:00: plan with the reels already found; research still running only adds reels for the next days
  const next = wanted.find((r) => !jobs.some((j) => (j.payload as { referenceGroup?: string }).referenceGroup === r.name));
  if (next && !late) {
    if (open || jobs.some((j) => now.getTime() - j.updatedAt.getTime() < RESEARCH_BREAK_MIN * 60_000)) return;
    const job = await queueResearch(next.id, AUTO_ACCOUNTS_PER_RUN, now).catch((e) => { void log("warn", "autopilot", `${day}: research for "${next.name}" not queued: ${(e as Error).message}`); return null; });
    if (!job) return;
    await db.job.update({ where: { id: job.id }, data: { payload: { ...(job.payload as object), daily: day } } });
    await log("info", "autopilot", `${day} research queued for ${next.name} (${todays.length} posts that day; pools full enough to skip: ${drawn.filter((r) => !wanted.includes(r)).map((r) => r.name).join(", ") || "none"})`);
    return;
  }
  if (evening || (open && !late)) return;

  // 2. Pick: every good reel research brought in joins the pool (each page's queue, best first), plus enough others for the day.
  let picked = 0;
  for (const rg of drawn) {
    const pending = await db.reference.findMany({ where: { niche: rg.name, status: "pending" }, orderBy: { createdAt: "desc" }, select: { id: true, views: true, score: true } });
    const top = pending.sort(bestFirst).filter((r, i) => (r.score ?? 0) >= POOL_SCORE || i < need[rg.name] + 2);
    if (top.length) await db.reference.updateMany({ where: { id: { in: top.map((r) => r.id) } }, data: { status: "selected" } });
    picked += top.length;
  }
  // 3. Plan today's slots only (lead time 2 h: a late video posts a little late) and queue the videos.
  const res = await planWeek(0, now, { day: l, leadH: 2 });
  const filled = res.groups.reduce((a, g) => a + Object.values(g.planned).reduce((x, y) => x + y, 0), 0);
  await log("info", "autopilot", `${day} planned: ${picked} reels picked, ${filled} of ${todays.length} posts planned, ${res.jobs} videos queued`);
}

/**
 * A video job failed (a content filter, a reel that can't be remade): its slot goes to the character's next reel
 * so the account still posts that day, up to MAX_SWAPS times per slot (the new job carries `swappedFrom` and the count).
 * Only while the slot is at least 90 minutes away and Making videos is on. The failed reel's queue entry
 * is marked "skipped" so it isn't planned again.
 */
export async function swapFailedReel(jobId: string) {
  const s = await getSettings();
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!s.makeVideos || !job || job.kind !== "generate" || job.status !== "failed" || !job.groupId || !job.slotAt) return null;
  const p = job.payload as { swappedFrom?: string; swaps?: number } | null;
  const swaps = p?.swaps ?? (p?.swappedFrom ? 1 : 0);
  if (swaps >= MAX_SWAPS) return null;
  if (job.slotAt.getTime() < Date.now() + 90 * 60_000) return null;
  const failed = await db.assignment.findFirst({ where: { jobId } });
  const bad = await unusable(); // this job is already marked failed, so its own reel is in here too
  const queue = (await db.assignment.findMany({ where: { groupId: job.groupId, status: "queued" }, select: { id: true, referenceId: true, rolled: true, createdAt: true } })).filter((a) => !bad.has(a.referenceId));
  if (!queue.length) return null;
  const refs = new Map((await db.reference.findMany({ where: { id: { in: queue.map((a) => a.referenceId) } }, select: { id: true, views: true, score: true } })).map((r) => [r.id, r]));
  queue.sort((a, b) => b.rolled - a.rolled || bestFirst(refs.get(a.referenceId), refs.get(b.referenceId)) || a.createdAt.getTime() - b.createdAt.getTime());
  // Prefer a reel no other account has around this slot.
  const taken = await recentlyUsed(new Date(job.slotAt.getTime() - REUSE_GAP_DAYS * 86400_000), new Date(job.slotAt.getTime() + 86400_000));
  const next = queue.find((a) => !taken.has(a.referenceId)) ?? queue[0];
  const fresh = await db.job.create({ data: { kind: "generate", referenceId: next.referenceId, groupId: job.groupId, slotAt: job.slotAt, dueAt: new Date(), payload: { swappedFrom: jobId, swaps: swaps + 1 } } });
  await db.assignment.update({ where: { id: next.id }, data: { status: "planned", slotAt: job.slotAt, jobId: fresh.id } });
  if (failed) await db.assignment.update({ where: { id: failed.id }, data: { status: "skipped", slotAt: null } });
  await log("info", "pipeline", `Video job ${jobId} failed; its slot goes to the next reel in the queue (job ${fresh.id})`);
  return fresh;
}
