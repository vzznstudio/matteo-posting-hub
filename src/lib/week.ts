import "server-only";
// Research by week (Monday to Sunday, the hub's time zone): the week list, each week's planner with the
// state of every slot, and the finished videos waiting for approval.
import { db, getSettings } from "./db";
import { cleanPlanner, DAYS, DEFAULT_ALLOT, FIRST_MIN, GROUP_COLORS, LAST_MIN, schedule, STEP_MIN } from "./planner";
import { localDate, localToUtc, plannedGroupIds, weekStart } from "./pipeline";
import { mediaUrl } from "./types";
import { refId } from "./ids";

export type WeekDTO = { id: string; label: string; tag: "Current week" | "Next week" | "Published" | ""; start: string; end: string; toReview: number };
/** green: scheduled or posted · yellow: planned, being made or waiting for approval · red: nothing approved for it, or it failed */
export type SlotState = "posted" | "scheduled" | "approval" | "making" | "waiting" | "failed" | "missing";
export type WeekCellDTO = { groupId: string; day: number; minute: number; state: SlotState; title: string; open: boolean }; // open: still ahead, with no reel chosen for it
export type WeekGroupDTO = { id: string; name: string; color: string; slots: number; green: number; yellow: number; red: number; queued: number };
export type WeekPlanDTO = { week: WeekDTO; days: string[]; groups: WeekGroupDTO[]; cells: WeekCellDTO[]; outside: string[]; makeVideos: boolean };
export type OutputDTO = {
  jobId: string; group: string; slotAt: string | null; videoUrl: string | null; caption: string; title: string; ref: string; refUrl: string;
  handle: string | null; views: number | null; summary: string; remakes: number; updatedAt: string;
};

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const fmt = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function weekOf(y: number, m: number, d: number, tz: string, now: Date): WeekDTO {
  const start = localToUtc(y, m, d, 0, tz), end = localToUtc(y, m, d + 7, 0, tz);
  const e = new Date(Date.UTC(y, m - 1, d + 6));
  const same = e.getUTCMonth() === m - 1;
  const label = `${same ? d : fmt(y, m, d)}–${fmt(e.getUTCFullYear(), e.getUTCMonth() + 1, e.getUTCDate())}`;
  const cur = weekStart(now, tz), next = weekStart(now, tz, 1);
  const tag = iso(y, m, d) === iso(cur.y, cur.m, cur.d) ? "Current week" : iso(y, m, d) === iso(next.y, next.m, next.d) ? "Next week" : end <= now ? "Published" : "";
  return { id: iso(y, m, d), label, tag, start: start.toISOString(), end: end.toISOString(), toReview: 0 };
}

/** Current week first, then next week, then finished weeks back to the first reel research found (12 at most). */
export async function getWeeks(now = new Date()): Promise<WeekDTO[]> {
  const tz = (await getSettings()).timezone;
  const first = await db.reference.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const ids = [0, 1];
  for (let w = -1; w >= -12; w--) {
    const s = weekStart(now, tz, w);
    if (!first || localToUtc(s.y, s.m, s.d + 7, 0, tz) <= first.createdAt) break;
    ids.push(w);
  }
  const weeks = ids.map((w) => { const s = weekStart(now, tz, w); return weekOf(s.y, s.m, s.d, tz, now); });
  const pending = await db.reference.findMany({ where: { hiddenAt: null, status: { in: ["new", "pending"] } }, select: { createdAt: true } });
  for (const w of weeks) w.toReview = pending.filter((r) => r.createdAt.toISOString() >= w.start && r.createdAt.toISOString() < w.end).length;
  return weeks;
}

/** One week of the Planner for the characters research feeds, with the state of every slot. */
export async function getWeekPlan(id: string | undefined, now = new Date()): Promise<WeekPlanDTO> {
  const s = await getSettings();
  const tz = s.timezone;
  const planner = cleanPlanner(s.planner);
  const cur = weekStart(now, tz);
  const [y, m, d] = (id && /^\d{4}-\d{2}-\d{2}$/.test(id) ? id : iso(cur.y, cur.m, cur.d)).split("-").map(Number);
  const week = weekOf(y, m, d, tz, now);
  const start = new Date(week.start), end = new Date(week.end);

  const [groups, folders, mixes] = await Promise.all([
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, folderId: true } }),
    db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } }),
    db.groupMix.findMany({ where: { weight: { gt: 0 } }, select: { groupId: true } }),
  ]);
  const folderOrder = folders.map((f) => f.id);
  const planned = plannedGroupIds(groups, folderOrder, planner);
  // Same colours as the Planner page: by position among the groups of the planned folders.
  const idx = new Map(folderOrder.map((f, i) => [f, i]));
  const colorOrder = groups.filter((g) => g.folderId && planner.folderIds.includes(g.folderId)).sort((a, b) => (idx.get(a.folderId!) ?? 0) - (idx.get(b.folderId!) ?? 0)).map((g) => g.id);
  const research = new Set(mixes.map((x) => x.groupId));
  const shown = planned.filter((g) => research.has(g));
  const outside = groups.filter((g) => research.has(g.id) && !planned.includes(g.id)).map((g) => g.name);

  const [assigns, posts, queued] = await Promise.all([
    db.assignment.findMany({ where: { groupId: { in: shown }, slotAt: { gte: start, lt: end }, status: { in: ["planned", "made"] } } }),
    db.post.findMany({ where: { groupId: { in: shown }, scheduledAt: { gte: start, lt: end } }, select: { id: true, groupId: true, scheduledAt: true, status: true, referenceId: true } }),
    db.assignment.groupBy({ by: ["groupId"], where: { groupId: { in: shown }, status: "queued" }, _count: true }),
  ]);
  const jobs = new Map((await db.job.findMany({ where: { id: { in: assigns.map((a) => a.jobId).filter((x): x is string => !!x) } }, select: { id: true, status: true } })).map((j) => [j.id, j.status]));
  const postById = new Map(posts.map((p) => [p.id, p]));

  const plan = schedule(planned, (k) => (planner.allot[k] ?? DEFAULT_ALLOT).perWeek);
  const name = new Map(groups.map((g) => [g.id, g.name]));
  const cells: WeekCellDTO[] = [];
  // What belongs to each slot: first what sits exactly on it, then the account's other work of that day (a post moved
  // by hand, one that went out late, or a day planned before the posting hours changed). Manual posts (no reel) never fill one: see manualPosts.ts.
  const slots = plan.filter((p) => shown.includes(p.key)).map((p) => ({ p, at: localToUtc(y, m, d + p.day, p.minute, tz) }));
  const onSlot = (key: string, t: Date) => slots.some((s) => s.p.key === key && s.at.getTime() === t.getTime());
  const spareA = assigns.filter((a) => !onSlot(a.groupId, a.slotAt!));
  const linked = new Set(assigns.map((a) => a.postId).filter(Boolean));
  const spareP = posts.filter((x) => x.referenceId && !linked.has(x.id) && !onSlot(x.groupId!, x.scheduledAt!));
  const take = <T,>(list: T[], hit: (x: T) => boolean) => { const i = list.findIndex(hit); return i < 0 ? undefined : list.splice(i, 1)[0]; };
  for (const { p, at } of slots) {
    let a = assigns.find((x) => x.groupId === p.key && x.slotAt!.getTime() === at.getTime());
    let post = a?.postId ? postById.get(a.postId) : posts.find((x) => x.referenceId && x.groupId === p.key && !linked.has(x.id) && x.scheduledAt!.getTime() === at.getTime());
    if (!a && !post) {
      a = take(spareA, (x) => x.groupId === p.key && localDate(x.slotAt!, tz).weekday === p.day);
      post = a?.postId ? postById.get(a.postId) : a ? undefined : take(spareP, (x) => x.groupId === p.key && localDate(x.scheduledAt!, tz).weekday === p.day);
    }
    const real = post?.scheduledAt ? localDate(post.scheduledAt, tz).minute : p.minute; // the time it really posts
    const row = Math.min(LAST_MIN, Math.max(FIRST_MIN, Math.round(real / STEP_MIN) * STEP_MIN)); // the grid row nearest to it
    const job = a?.jobId ? jobs.get(a.jobId) : undefined;
    let state: SlotState;
    if (post) state = post.status === "published" ? "posted" : post.status === "failed" ? "failed" : "scheduled";
    else if (a?.status === "planned") state = job === "review" ? "approval" : job === "failed" ? "failed" : job === "running" ? "making" : "waiting";
    else state = "missing";
    const what: Record<SlotState, string> = {
      posted: "posted", scheduled: "scheduled", approval: "made, waiting for your approval (Output approval)", making: "being made now",
      waiting: s.makeVideos ? "planned, video not made yet" : "planned; making videos is off", failed: post ? "sending failed (retry it in the Queue)" : "making it failed (see Pipeline)",
      missing: at < now ? "no research video was posted" : "no approved reel for this slot",
    };
    cells.push({ groupId: p.key, day: p.day, minute: row, state, open: state === "missing" && at > now, title: `${name.get(p.key)} · ${DAYS[p.day]} ${String(Math.floor(real / 60)).padStart(2, "0")}:${String(real % 60).padStart(2, "0")} · ${what[state]}` });
  }
  const tone = (st: SlotState) => (st === "posted" || st === "scheduled" ? "green" : st === "missing" || st === "failed" ? "red" : "yellow");
  const out: WeekGroupDTO[] = shown.map((g) => {
    const mine = cells.filter((c) => c.groupId === g);
    return {
      id: g, name: name.get(g) ?? "", color: GROUP_COLORS[Math.max(0, colorOrder.indexOf(g)) % GROUP_COLORS.length], slots: mine.length,
      green: mine.filter((c) => tone(c.state) === "green").length, yellow: mine.filter((c) => tone(c.state) === "yellow").length, red: mine.filter((c) => tone(c.state) === "red").length,
      queued: queued.find((q) => q.groupId === g)?._count ?? 0,
    };
  });
  const days = DAYS.map((dd, i) => `${dd} ${fmt(y, m, d + i)}`);
  return { week, days, groups: out, cells, outside, makeVideos: s.makeVideos };
}

/** Finished videos waiting for a person: Research > Output approval. */
export async function getOutputs(): Promise<OutputDTO[]> {
  const jobs = await db.job.findMany({ where: { kind: "generate", status: "review" }, orderBy: { slotAt: "asc" }, include: { reference: true } });
  const groups = new Map((await db.group.findMany({ where: { id: { in: jobs.map((j) => j.groupId!).filter(Boolean) } }, select: { id: true, name: true } })).map((g) => [g.id, g.name]));
  const p = (j: (typeof jobs)[number]) => (j.payload && typeof j.payload === "object" ? (j.payload as { output?: { mediaId?: string; caption?: string; title?: string }; feedback?: unknown[] }) : {});
  const media = new Map((await db.media.findMany({ where: { id: { in: jobs.map((j) => p(j).output?.mediaId ?? "").filter(Boolean) } } })).map((x) => [x.id, mediaUrl(x.id, x.fileName)]));
  return jobs.map((j) => {
    const o = p(j).output ?? {};
    return {
      jobId: j.id, group: groups.get(j.groupId ?? "") ?? "", slotAt: j.slotAt?.toISOString() ?? null, videoUrl: o.mediaId ? media.get(o.mediaId) ?? null : null,
      caption: o.caption ?? "", title: o.title ?? "", ref: j.reference ? refId(j.reference.num) : "", refUrl: j.reference?.url ?? "", handle: j.reference?.handle ?? null,
      views: j.reference?.views ?? null, summary: j.reference?.summary ?? "", remakes: Array.isArray(p(j).feedback) ? p(j).feedback!.length : 0, updatedAt: j.updatedAt.toISOString(),
    };
  });
}
