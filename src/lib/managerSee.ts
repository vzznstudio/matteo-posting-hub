import "server-only";
// What the system manager can look at (GET /api/manager/see/<what>). Reads only. Accounts another system posts to (GTA) never show.
import { db, getSettings } from "./db";
import { folderStatus, planFolder } from "./driveBatch";
import { getCarousels } from "./carousels";
import { getCreditWeeks } from "./credits";
import { localDate, localToUtc, plannedGroupIds } from "./pipeline";
import { cleanPlanner, DEFAULT_ALLOT, expectedCredits } from "./planner";
import { getPlannerData } from "./queries";
import { getReelQueue } from "./queueData";
import { soundChoices } from "./reelSounds";
import { analyse } from "./stats";
import { getStatistics } from "./statsData";
import { publicMediaUrl } from "./storage";
import { byPlatform, type Track } from "./types";
import { getWeekPlan } from "./week";
import { cleanShortId, matchProfile, Refused, shortId, type See } from "./managerRules";
import { isOffPanel } from "./rules";

const DAY = 86400_000;
const OPEN = ["queued", "running", "deferred", "review"];
const clip = (s: string | null | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n)}…` : s || null);

/** "Thu 24 Dec 17:30" in the hub's time zone (Italian time). */
export const when = (at: Date | string | null | undefined, tz: string) =>
  at ? new Date(at).toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replaceAll(",", "") : null;

/** Every profile of the panel, without the accounts another system handles. */
export async function getProfiles() {
  const groups = await db.group.findMany({ orderBy: { position: "asc" }, include: { folder: true, mix: true, accounts: { include: { account: true }, orderBy: { position: "asc" } } } });
  return groups
    .map((g) => ({ ...g, accounts: g.accounts.map((a) => a.account).filter((a) => !a.offPanel && !isOffPanel(a)).sort(byPlatform) }))
    .filter((g) => !isOffPanel(g))
    .map((g) => ({ ...g, handles: g.accounts.map((a) => (a.handle ?? "").replace(/^@/, "")).filter(Boolean) }));
}
export type Profile = Awaited<ReturnType<typeof getProfiles>>[number];
export const findProfile = async (name: unknown) => matchProfile(name, await getProfiles());

const POST = { group: { select: { name: true, tiktokDraft: true } }, media: { include: { media: true }, orderBy: { position: "asc" as const } }, targets: { include: { account: true, story: { select: { status: true, error: true } } } } };
const oursOnly = { account: { offPanel: false } };

/** The one post a short id means. A post with a channel of another system isn't the manager's. */
export async function findPost(id: unknown) {
  const s = cleanShortId(id);
  const rows = await db.post.findMany({ where: { id: { endsWith: s } }, include: POST, take: 2 });
  if (rows.length !== 1) throw new Refused(rows.length ? `"${s}" fits more than one post, give the full id` : `No post "${s}"`);
  if (rows[0].targets.some((t) => t.account.offPanel || isOffPanel(t.account))) throw new Refused("That post belongs to another system");
  return rows[0];
}
export async function findJob(id: unknown) {
  const s = cleanShortId(id);
  const rows = await db.job.findMany({ where: { id: { endsWith: s } }, include: { reference: true }, take: 2 });
  if (rows.length !== 1) throw new Refused(rows.length ? `"${s}" fits more than one job, give the full id` : `No job "${s}"`);
  return rows[0];
}
type PostRow = Awaited<ReturnType<typeof findPost>>;
type JobRow = Awaited<ReturnType<typeof findJob>>;

export function postView(p: PostRow, tz: string, full = false) {
  return {
    id: shortId(p.id), profile: p.group?.name ?? "(no profile)", time: when(p.scheduledAt, tz), status: p.enabled ? p.status : "paused or draft", format: p.format,
    title: p.title || null, caption: full ? p.caption : clip(p.caption, 90),
    platforms: [...p.targets].sort((a, b) => byPlatform(a.account, b.account)).filter((t) => t.enabled).map((t) => ({
      platform: t.account.platform, status: t.status, ...(t.url ? { link: t.url } : {}), ...(t.error ? { reason: clip(t.error, 300) } : {}),
      ...(t.story ? { story: t.story.status, ...(t.story.error ? { storyReason: clip(t.story.error, 300) } : {}) } : {}),
      ...(t.account.platform === "tiktok" && p.group?.tiktokDraft ? { note: "arrives as a draft in the TikTok app" } : {}),
    })),
    ...(p.music ? { sound: `${(p.music as Track).title} (${(p.music as Track).artist})` } : {}),
    ...(full ? { files: p.media.map((m) => publicMediaUrl(m.media.id, m.media.fileName)) } : {}),
  };
}

async function postRows(where: object, order: "asc" | "desc", take: number) {
  const { timezone: tz } = await getSettings();
  const rows = await db.post.findMany({ where: { AND: [where, { targets: { every: oursOnly } }] }, orderBy: { scheduledAt: order }, take, include: POST });
  return rows.filter((p) => !p.targets.some((t) => isOffPanel(t.account))).map((p) => postView(p, tz));
}

async function jobRows(where: object, take = 60) {
  const [{ timezone: tz }, groups] = await Promise.all([getSettings(), db.group.findMany({ select: { id: true, name: true } })]);
  const name = new Map(groups.map((g) => [g.id, g.name]));
  const rows = await db.job.findMany({ where, orderBy: { dueAt: "asc" }, take, include: { reference: true } });
  return rows.map((j) => jobView(j, name, tz));
}
export function jobView(j: JobRow, name: Map<string, string>, tz: string) {
  return {
    id: shortId(j.id), kind: j.kind === "generate" ? "video" : j.kind, status: j.status,
    profile: j.groupId ? name.get(j.groupId) ?? null : null, niche: (j.payload as { referenceGroup?: string } | null)?.referenceGroup ?? j.reference?.niche ?? null,
    reel: j.reference ? `#${j.reference.num}` : null, postsAt: when(j.slotAt, tz), due: when(j.dueAt, tz), updated: when(j.updatedAt, tz), tries: j.attempts, note: clip(j.note, 300), error: clip(j.error, 300),
  };
}

const failedPosts = (days: number) => postRows({ enabled: true, scheduledAt: { gte: new Date(Date.now() - days * DAY) }, targets: { some: { enabled: true, status: "failed" } } }, "desc", 40);

/** Balances the video jobs last read, once the panel keeps them. */
const balances = (s: object, tz: string) => {
  const b = (s as { higgsfield?: { balances?: Record<string, { credits: number; at: string }> } }).higgsfield?.balances;
  return b && Object.keys(b).length ? Object.entries(b).map(([account, x]) => ({ account: Number(account), credits: x.credits, read: when(x.at, tz) })) : "not kept by the panel yet: read it in Higgsfield";
};

/** The Drive functions explain a refusal in a plain Error: hand it on as one. */
export const drive = <T,>(p: Promise<T>) => p.catch((e: Error) => { throw new Refused(e.message); });

export async function see(what: See, q: Record<string, string | undefined>) {
  const s = await getSettings(), tz = s.timezone, now = new Date();
  switch (what) {
    case "today": {
      const l = localDate(now, tz);
      const start = localToUtc(l.y, l.m, l.d, 0, tz), end = localToUtc(l.y, l.m, l.d + 2, 0, tz);
      const [posts, jobs, failed, failedJobs, overdue] = await Promise.all([
        postRows({ enabled: true, scheduledAt: { gte: start, lt: end } }, "asc", 80),
        jobRows({ status: { in: OPEN } }), failedPosts(3),
        jobRows({ status: "failed", updatedAt: { gte: new Date(now.getTime() - 2 * DAY) } }),
        db.job.findFirst({ where: { status: "queued", dueAt: { lt: new Date(now.getTime() - 3600_000) } } }),
      ]);
      const running = jobs.filter((j) => j.status === "running").length;
      return { now: when(now, tz), automatic: s.autopilot, makingVideos: s.makeVideos, postsTodayAndTomorrow: posts, openJobs: jobs, failedPosts: failed, failedJobs, stuck: !!overdue && !running ? "Work has been due for over an hour and nothing is running" : null };
    }
    case "queue": {
      const g = q.name ? await findProfile(q.name) : null;
      const mine = g ? { groupId: g.id } : {};
      return {
        now: when(now, tz),
        upcoming: await postRows({ ...mine, enabled: true, scheduledAt: { gte: now } }, "asc", 60),
        paused: await postRows({ ...mine, enabled: false, scheduledAt: { not: null } }, "desc", 20),
        past: await postRows({ ...mine, enabled: true, scheduledAt: { lt: now } }, "desc", g ? 20 : 30),
      };
    }
    case "failed": return { last14Days: await failedPosts(14) };
    case "jobs": return { now: when(now, tz), open: await jobRows({ status: { in: OPEN } }), endedLast2Days: await jobRows({ status: { in: ["done", "failed", "cancelled"] }, updatedAt: { gte: new Date(now.getTime() - 2 * DAY) } }) };
    case "job": {
      const j = await findJob(q.name);
      const [g, spent, post] = await Promise.all([
        j.groupId ? db.group.findUnique({ where: { id: j.groupId }, select: { id: true, name: true } }) : null,
        db.creditUse.aggregate({ _sum: { credits: true }, where: { jobId: j.id } }), j.postId ? db.post.findUnique({ where: { id: j.postId }, select: { id: true } }) : null,
      ]);
      return { ...jobView(j, new Map(g ? [[g.id, g.name]] : []), tz), error: j.error, creditsSpent: spent._sum.credits ?? 0, post: post ? shortId(post.id) : null, reelLink: j.reference?.url ?? null };
    }
    case "profile": {
      const all = await getProfiles();
      const planner = cleanPlanner(s.planner);
      if (!q.name) return { profiles: all.map((g) => ({ name: g.name, folder: g.folder?.name ?? null, accounts: g.accounts.map((a) => `${a.platform} @${(a.handle ?? a.name).replace(/^@/, "")}${a.active ? "" : " (off)"}`) })) };
      const g = matchProfile(q.name, all);
      const folders = await db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } });
      const planned = plannedGroupIds(all, folders.map((f) => f.id), planner).includes(g.id);
      return {
        name: g.name, folder: g.folder?.name ?? null,
        accounts: g.accounts.map((a) => ({ platform: a.platform, account: (a.handle ?? a.name).replace(/^@/, ""), connected: a.status === "connected", on: a.active })),
        niches: g.mix.filter((m) => m.weight > 0).map((m) => `${m.referenceGroup} ${m.weight}%`), postsPerWeek: planned ? (planner.allot[g.id] ?? DEFAULT_ALLOT).perWeek : "by hand",
        tiktokArrivesAsDraft: g.tiktokDraft, character: g.character || null, referenceImages: g.sheets.length, outfits: g.outfitsUrl,
      };
    }
    case "characters": {
      const g = await findProfile(q.name);
      const media = await db.media.findMany({ where: { id: { in: g.sheets } } });
      return { profile: g.name, character: g.character || null, outfits: g.outfitsUrl, images: g.sheets.flatMap((id) => media.filter((m) => m.id === id)).map((m) => ({ name: m.originalName, url: publicMediaUrl(m.id, m.fileName) })) };
    }
    case "reels": {
      const niches = await db.referenceGroup.findMany({ orderBy: { position: "asc" } });
      const n = String(q.name ?? "").trim().toLowerCase();
      const queue = await getReelQueue(await getWeekPlan(undefined, now));
      if (!n) return { niches: niches.map((r) => ({ name: r.name, referenceAccounts: r.handles.length, reelsWaiting: queue.find((x) => x.niche === r.name)?.pending ?? 0 })) };
      const rg = niches.find((r) => r.name === n);
      if (!rg) throw new Refused(`No niche "${n}". There are: ${niches.map((r) => r.name).join(", ")}`);
      const x = queue.find((y) => y.niche === n);
      const cards = (x?.cards ?? []).map((c) => ({
        reel: `#${c.num}`, link: c.url, from: c.handle, views: c.views, what: clip(c.summary, 140), state: c.section === "done" ? "used everywhere it can be" : c.section === "week" ? "this week" : "waiting",
        profiles: c.profiles.map((p) => `${p.name}: ${p.state}${p.at ? ` ${when(p.at, tz)}` : ""}`),
      }));
      return { niche: n, referenceAccounts: rg.handles, waiting: x?.pending ?? 0, reels: cards.filter((c) => c.state !== "used everywhere it can be").slice(0, 60), used: cards.filter((c) => c.state === "used everywhere it can be").slice(0, 30) };
    }
    case "planner": {
      const d = await getPlannerData();
      const ids = new Set(plannedGroupIds(d.groups, d.folders.map((f) => f.id), d.planner)), ours = new Set((await getProfiles()).map((g) => g.id));
      const rows = d.groups.filter((g) => ids.has(g.id) && ours.has(g.id)).map((g) => {
        const a = d.planner.allot[g.id] ?? DEFAULT_ALLOT, each = expectedCredits(a, d.planner.rates, d.real[g.id]);
        return { profile: g.name, postsPerWeek: a.perWeek, creditsPerVideo: each, creditsPerWeek: each * a.perWeek };
      });
      const folder = new Map(d.folders.map((f) => [f.id, f.name]));
      return {
        profiles: rows, totalPostsPerWeek: rows.reduce((n, r) => n + r.postsPerWeek, 0), totalCreditsPerWeek: rows.reduce((n, r) => n + r.creditsPerWeek, 0), spentThisWeek: d.spent,
        madeFirst: d.planner.priority.map((id) => folder.get(id)).filter(Boolean), daysKept: Object.entries(d.planner.onlyDays).map(([day, f]) => ({ day, onlyFor: f.map((id) => folder.get(id)).filter(Boolean) })),
      };
    }
    case "carousels": {
      const c = await getCarousels();
      return {
        on: c.config.on, waitsForApproval: c.config.review, perDay: c.config.perDay,
        carousels: c.list.slice(0, 40).map((x) => ({
          number: x.num, status: x.status, time: when(x.slotAt, tz), topic: x.topic, english: x.hookEn, italian: x.hookIt, posts: x.postStatus, error: clip(x.error, 200),
          ...(x.status === "review" ? { captionEnglish: x.captionEn, captionItalian: x.captionIt, slidesEnglish: x.slidesEn.map(full), slidesItalian: x.slidesIt.map(full), claims: x.claims } : {}),
        })),
      };
    }
    case "credits": {
      const weeks = await getCreditWeeks(4);
      return {
        balances: balances(s, tz),
        weeks: weeks.map((w) => ({
          week: w.label, current: w.current, spent: w.actual, planned: w.planned,
          ...(w.current ? { days: w.days.map((d) => ({ day: d.label, spent: d.actual, planned: d.planned })), profiles: w.accounts.map((a) => ({ profile: a.group, videos: a.videos, spent: a.actual, planned: a.planned })) } : {}),
        })),
      };
    }
    case "stats": {
      const g = q.name ? await findProfile(q.name) : null;
      const data = await getStatistics(), st = { ...data, ...analyse(data.posts) };
      const lane = (x: (typeof st.pages)[number]) => ({ name: x.name, platform: x.platform, uploaded: x.uploaded, withNumbers: x.posts, typicalViews: x.typical, best: x.best, total: x.total, verdict: x.verdict });
      const posts = st.posts.filter((p) => (!g || p.groupId === g.id) && p.views !== null).sort((a, b) => b.views! - a.views!);
      return {
        lastRead: when(st.lastRead, tz), covers: "Instagram and YouTube: videos made from research and manual ones",
        pages: st.pages.filter((x) => !g || x.name === g.name).map(lane), ...(g ? {} : { topics: st.topics.map(lane) }),
        best: posts.slice(0, 15).map((p) => ({ profile: p.profile, platform: p.platform, made: p.source, ...(p.refNum != null ? { reel: `#${p.refNum}` } : {}), views: p.views, likes: p.likes, live: when(p.liveAt, tz), link: p.url, what: clip(p.summary, 100) })),
      };
    }
    // Reads the folder and works out the times. It keeps a numbered plan for `book-folder`, and books nothing.
    case "folder-plan": {
      const g = await findProfile(q.name);
      return drive(planFolder({ profile: g.name, link: q.link, every: q.every, start: q.start, only: q.only?.split(","), caption: q.caption }));
    }
    case "folders": {
      if (q.name && !/^\d+$/.test(q.name)) throw new Refused("Give the plan's number");
      return { folders: await drive(folderStatus(q.name ? Number(q.name) : undefined)) };
    }
    // Instagram's reel sounds: trending now, or a search. Each has a clip, so `sound` and `schedule` can mix it in.
    case "sounds": {
      const g = await findProfile(q.name);
      const account = g.accounts.find((a) => a.platform === "instagram" && a.provider === "postiz" && a.active);
      if (!account) throw new Refused(`${g.name} has no Instagram account to look for sounds with`);
      const { usable, trendingSongs } = await soundChoices(account, q.search ?? "").catch((e: Error) => { throw new Refused(e.message); });
      return { profile: g.name, list: q.search ? `search: ${q.search}` : "trending on Instagram now", sounds: usable.slice(0, 30), ...(q.search ? {} : { trendingSongs, note: "The songs have no clip here: search a name to find a reel that uses it" }) };
    }
    case "log": {
      const rows = await db.log.findMany({ orderBy: { at: "desc" }, take: 150 });
      return { lines: rows.filter((l) => !/gta/i.test(l.message)).slice(0, 100).map((l) => `${when(l.at, tz)} ${l.level} ${l.area}: ${clip(l.message, 300)}`) };
    }
  }
}

/** /media/x.jpg -> the public address. */
const full = (url: string) => `${(process.env.APP_URL || "").replace(/\/$/, "")}${url}`;
