import "server-only";
import { db, getSettings } from "./db";
import { cleanPlanner, DEFAULT_ALLOT, schedule } from "./planner";
import { getExtras, getHeld } from "./extrasData";
import { getRealCosts } from "./costs";
import { isoDay } from "./extras";
import { mediaUrl, previewUrl, byPlatform, type AccountDTO, type GroupDTO, type MediaDTO, type PostDTO, type Track } from "./types";
import { refId } from "./ids";
import { localDate, localToUtc, plannedGroupIds, weekStart } from "./pipeline";

const WEEK_ONE = { y: 2026, m: 12, d: 14 }; // Monday of the first autopilot week

/** "Week 1 · Day 1 · 14 Dec 2026" for a research post, counted in the hub's time zone. */
function postDayLabel(at: Date | null, tz: string) {
  if (!at) return null;
  const l = localDate(at, tz);
  const days = Math.floor((Date.UTC(l.y, l.m - 1, l.d) - Date.UTC(WEEK_ONE.y, WEEK_ONE.m - 1, WEEK_ONE.d)) / 86400_000);
  const date = localToUtc(l.y, l.m, l.d, 12 * 60, tz).toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric" });
  return days < 0 ? date : `Week ${Math.floor(days / 7) + 1} · Day ${(days % 7) + 1} · ${date}`;
}

type AccountRow = { id: string; provider: string; platform: string; name: string; handle: string | null; avatar: string | null; status: string; active: boolean; offPanel: boolean; profileUrl: string | null };
const toAccount = (a: AccountRow): AccountDTO => ({
  id: a.id, provider: a.provider, platform: a.platform, name: a.name, handle: a.handle, avatar: a.avatar, status: a.status,
  active: a.active, offPanel: a.offPanel, profileUrl: a.profileUrl,
});

export const getFolders = () => db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, research: true } });

type MediaRow = {
  id: string; fileName: string; mime: string; originalName: string; size: bigint; width: number | null; height: number | null;
  duration: number | null; createdAt: Date; trashedAt: Date | null;
};
export const toMedia = (m: MediaRow): MediaDTO => ({
  id: m.id, url: mediaUrl(m.id, m.fileName), previewUrl: previewUrl(m.id, m.fileName, m.mime), mime: m.mime, originalName: m.originalName, size: Number(m.size),
  width: m.width, height: m.height, duration: m.duration, createdAt: m.createdAt.toISOString(),
  trashedAt: m.trashedAt?.toISOString() ?? null,
});

/** Every connected account; the ones another system handles (offPanel) come last on their platform. */
export async function getAccounts() {
  const rows = await db.account.findMany({ orderBy: [{ name: "asc" }] });
  return rows
    .map(toAccount)
    .sort((a, b) => byPlatform(a, b) || Number(a.offPanel) - Number(b.offPanel));
}

export async function getGroups(): Promise<GroupDTO[]> {
  const groups = await db.group.findMany({
    orderBy: { position: "asc" },
    include: { accounts: { include: { account: true }, orderBy: { position: "asc" } }, mix: true },
  });
  const sheetFiles = new Map((await db.media.findMany({ where: { id: { in: groups.flatMap((g) => g.sheets) } }, select: { id: true, fileName: true } })).map((m) => [m.id, mediaUrl(m.id, m.fileName)]));
  return groups.map((g) => ({
    sheets: g.sheets.filter((id) => sheetFiles.has(id)).map((id) => ({ id, url: sheetFiles.get(id)! })), sheetOn: g.sheetOn, outfitsUrl: g.outfitsUrl,
    id: g.id, name: g.name, folderId: g.folderId, hidden: g.hidden, tiktokDraft: g.tiktokDraft, blendSound: g.blendSound,
    niche: g.niche, persona: g.persona, character: g.character, accounts: g.accounts.map((ga) => toAccount(ga.account)).sort(byPlatform),
    mix: g.mix.filter((m) => m.weight > 0).map((m) => ({ rg: m.referenceGroup, weight: m.weight })).sort((a, b) => b.weight - a.weight),
  }));
}

export async function getMedia(trashed: boolean) {
  const rows = await db.media.findMany({
    where: { trashedAt: trashed ? { not: null } : null, source: "upload" }, // reference clips live on the Research page
    orderBy: trashed ? { trashedAt: "desc" } : { createdAt: "desc" },
  });
  return rows.map(toMedia);
}

export async function getPosts(): Promise<PostDTO[]> {
  const posts = await db.post.findMany({
    orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
    include: {
      group: true,
      media: { include: { media: true }, orderBy: { position: "asc" } },
      targets: { include: { account: true, story: { select: { status: true, error: true } } } },
    },
  });
  const tz = (await getSettings()).timezone;
  return posts.map((p) => ({
    id: p.id,
    groupId: p.groupId,
    groupName: p.group?.name ?? null,
    research: !!p.referenceId,
    researchLabel: p.referenceId ? postDayLabel(p.scheduledAt, tz) : null,
    format: p.format as PostDTO["format"],
    caption: p.caption,
    title: p.title,
    music: (p.music as Track | null) ?? null,
    scheduledAt: p.scheduledAt?.toISOString() ?? null,
    enabled: p.enabled,
    status: p.status,
    media: p.media.map((pm) => toMedia(pm.media)),
    targets: p.targets
      .map((t) => ({ accountId: t.accountId, enabled: t.enabled, status: t.status, error: t.error, url: t.url, story: t.story, account: toAccount(t.account) }))
      .sort((a, b) => byPlatform(a.account, b.account)),
  }));
}

/** Groups, folders and the saved planner. First visit: plan the "Characters" folder(s). */
export async function getPlannerData() {
  const [groups, folders, s] = await Promise.all([getGroups(), getFolders(), getSettings()]);
  const planner = cleanPlanner(s.planner);
  if (s.planner === null) planner.folderIds = folders.filter((f) => /character/i.test(f.name)).map((f) => f.id);
  // Posts booked on top of the plan, and what this week has cost so far.
  const tz = s.timezone, now = new Date();
  const plan = schedule(plannedGroupIds(groups, folders.map((f) => f.id), planner), (k) => (planner.allot[k] ?? DEFAULT_ALLOT).perWeek);
  const w = weekStart(now, tz), today = localDate(now, tz);
  const real = await getRealCosts(planner, now);
  const [extras, held, spent] = await Promise.all([
    getExtras(localToUtc(2026, 11, 30, 0, tz), plan, planner, real, tz, now), // the day posting started
    getHeld(plan, planner, new Map(groups.map((g) => [g.id, g.folderId])), tz),
    db.creditUse.aggregate({ _sum: { credits: true }, where: { at: { gte: localToUtc(w.y, w.m, w.d, 0, tz) } } }),
  ]);
  return { groups, folders, planner, extras, held, real, spent: Math.round((spent._sum.credits ?? 0) * 10) / 10, today: isoDay(today.y, today.m, today.d) };
}

/* ---------- viral pipeline ---------- */

export type ReferenceDTO = {
  id: string; num: number; niche: string; url: string; handle: string | null; views: number | null; medianViews: number | null; multiple: number | null;
  likes: number | null; postedAt: string | null; caption: string; summary: string; brief: string; score: number | null;
  clipUrl: string | null; thumbUrl: string | null; source: string; status: string; approvedFor: string[]; createdAt: string; decidedAt: string | null;
};
export type ReferenceGroupDTO = { id: string; name: string; handles: string[]; rankBy: string; researched: number };
export type ResearchRunDTO = { id: string; group: string; status: string; dueAt: string; updatedAt: string; accounts: number; pick: number | null; finds: FindDTO[] | null; note: string; error: string | null };
export type FindDTO = { handle: string; code: string; views: number; likes: number | null; comments: number | null; postedAt: string | null };
export type JobDTO = {
  id: string; kind: string; status: string; dueAt: string; slotAt: string | null; groupId: string | null; referenceId: string | null;
  referenceLabel: string | null; postId: string | null; attempts: number; note: string; error: string | null; updatedAt: string; hasChat: boolean;
};

/** "cartoons · 20 accounts · 214 reels read" for a research job. */
export function researchLabel(payload: unknown, result: unknown) {
  const p = (payload ?? {}) as { referenceGroup?: string; handles?: string[] };
  const finds = (result as { finds?: unknown[] } | null)?.finds;
  if (!p.referenceGroup) return null;
  return [p.referenceGroup, `${p.handles?.length ?? 0} accounts`, Array.isArray(finds) ? `${finds.length} reels read` : null].filter(Boolean).join(" · ");
}

export async function getResearchData() {
  const recent = new Date(Date.now() - 14 * 86400_000);
  const [refs, jobs, groups, rgs] = await Promise.all([
    db.reference.findMany({
      // Picked reels are not here: they grow without limit and would push others out of the 200 (see queueData.ts).
      where: { hiddenAt: null, status: { not: "selected" }, OR: [{ status: { in: ["new", "pending", "later"] } }, { decidedAt: { gte: recent } }] },
      orderBy: [{ score: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 200,
    }),
    db.job.findMany({
      where: { hiddenAt: null, OR: [{ status: { in: ["queued", "running", "review", "deferred", "failed"] } }, { updatedAt: { gte: recent } }] },
      orderBy: [{ dueAt: "asc" }],
      include: { reference: { select: { num: true, summary: true, url: true, handle: true } } },
      take: 300,
    }),
    getGroups(),
    db.referenceGroup.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
  ]);
  const mediaIds = refs.flatMap((r) => [r.clipMediaId, r.thumbMediaId]).filter((x): x is string => !!x);
  const media = new Map((await db.media.findMany({ where: { id: { in: mediaIds } } })).map((m) => [m.id, mediaUrl(m.id, m.fileName)]));
  const references: ReferenceDTO[] = refs.map((r) => ({
    id: r.id, num: r.num, niche: r.niche, url: r.url, handle: r.handle, views: r.views, medianViews: r.medianViews, multiple: r.multiple, likes: r.likes,
    postedAt: r.postedAt?.toISOString() ?? null, caption: r.caption, summary: r.summary, brief: r.brief, score: r.score,
    clipUrl: r.clipMediaId ? media.get(r.clipMediaId) ?? null : null, thumbUrl: r.thumbMediaId ? media.get(r.thumbMediaId) ?? null : null,
    source: r.source, status: r.status, approvedFor: r.approvedFor, createdAt: r.createdAt.toISOString(), decidedAt: r.decidedAt?.toISOString() ?? null,
  }));
  const chats = new Set((await db.jobChat.findMany({ where: { jobId: { in: jobs.map((j) => j.id) } }, distinct: ["jobId"], select: { jobId: true } })).map((c) => c.jobId));
  const jobRows: JobDTO[] = jobs.map((j) => ({
    id: j.id, kind: j.kind, status: j.status, dueAt: j.dueAt.toISOString(), slotAt: j.slotAt?.toISOString() ?? null, groupId: j.groupId,
    referenceId: j.referenceId,
    referenceLabel: j.reference
      ? `${refId(j.reference.num)} · ` + (j.reference.summary.slice(0, 80) || (j.reference.handle ? `@${j.reference.handle}` : j.reference.url))
      : j.kind === "research" ? researchLabel(j.payload, j.result) : null,
    postId: j.postId, attempts: j.attempts, note: j.note, error: j.error, updatedAt: j.updatedAt.toISOString(), hasChat: chats.has(j.id),
  }));
  const referenceGroups: ReferenceGroupDTO[] = rgs.map((r) => ({ id: r.id, name: r.name, handles: r.handles, rankBy: r.rankBy, researched: Object.keys((r.researchedAt ?? {}) as object).length }));
  // Research runs by group, newest first, with every reel each one found.
  const runs: ResearchRunDTO[] = (await db.job.findMany({ where: { kind: "research", hiddenAt: null }, orderBy: { createdAt: "desc" }, take: 40 })).map((j) => {
    const p = (j.payload ?? {}) as { referenceGroup?: string; handles?: string[]; pick?: number };
    const r = (j.result ?? null) as { finds?: FindDTO[] } | null;
    return { id: j.id, group: p.referenceGroup ?? "", status: j.status, dueAt: j.dueAt.toISOString(), updatedAt: j.updatedAt.toISOString(), accounts: p.handles?.length ?? 0, pick: p.pick ?? null, finds: r?.finds ?? null, note: j.note, error: j.error };
  });
  return { references, jobs: jobRows, groups, referenceGroups, runs };
}

/* ---------- the weekly plan ---------- */

export type PlanItemDTO = { id: string; status: string; slotAt: string | null; rg: string; rolled: number; jobStatus: string | null; url: string; handle: string | null; views: number | null; summary: string };
export type CharacterPlanDTO = { groupId: string; name: string; mix: { rg: string; weight: number }[]; queued: Record<string, number>; made: number; items: PlanItemDTO[] };

/** Every character with a mix: its queues, what is planned from last week to two weeks ahead, and how much it has made. */
export async function getPlanData() {
  const [groups, s] = await Promise.all([getGroups(), getSettings()]);
  const withMix = groups.filter((g) => g.mix.length);
  const ids = withMix.map((g) => g.id);
  const since = new Date(Date.now() - 8 * 86400_000), until = new Date(Date.now() + 15 * 86400_000);
  const rows = await db.assignment.findMany({ where: { groupId: { in: ids } }, orderBy: { slotAt: "asc" } });
  const refs = new Map((await db.reference.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.referenceId))] } } })).map((r) => [r.id, r]));
  const jobs = new Map((await db.job.findMany({ where: { id: { in: rows.map((r) => r.jobId).filter((x): x is string => !!x) } }, select: { id: true, status: true } })).map((j) => [j.id, j.status]));
  const characters: CharacterPlanDTO[] = withMix.map((g) => {
    const mine = rows.filter((r) => r.groupId === g.id);
    const queued: Record<string, number> = {};
    for (const r of mine.filter((r) => r.status === "queued")) queued[r.referenceGroup] = (queued[r.referenceGroup] ?? 0) + 1;
    const items = mine
      .filter((r) => r.slotAt && r.slotAt >= since && r.slotAt <= until && (r.status === "planned" || r.status === "made"))
      .map((r) => {
        const ref = refs.get(r.referenceId);
        return {
          id: r.id, status: r.status, slotAt: r.slotAt?.toISOString() ?? null, rg: r.referenceGroup, rolled: r.rolled, jobStatus: r.jobId ? jobs.get(r.jobId) ?? null : null,
          url: ref?.url ?? "", handle: ref?.handle ?? null, views: ref?.views ?? null, summary: ref?.summary ?? "",
        };
      });
    return { groupId: g.id, name: g.name, mix: g.mix, queued, made: mine.filter((r) => r.status === "made").length, items };
  });
  return { characters, makeVideos: s.makeVideos, autopilot: s.autopilot };
}
