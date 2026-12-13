// Read-only views of the pipeline, for the tracker connector (/api/mcp/<key>) and the agent status route.
import { createHmac, timingSafeEqual } from "node:crypto";
import { db, getSettings } from "./db";
import { refId } from "./ids";

/** The tracker's URL key: derived from the runner token, so it needs no setting and changes with it. */
export async function trackerKey() {
  const token = process.env.AGENT_TOKEN || (await getSettings()).agentToken || "";
  return token.length >= 32 ? createHmac("sha256", token).update("tracker").digest("hex").slice(0, 40) : null;
}
export async function trackerKeyOk(key: string) {
  const want = await trackerKey();
  if (!want) return false;
  const a = Buffer.from(key), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

const clamp = (v: unknown, d: number, max: number) => Math.max(1, Math.min(max, Number(v) || d));
type Payload = { referenceGroup?: string; handles?: string[] } | null;
type Result = { finds?: { handle: string; code: string; views: number }[]; costCredits?: number; prompt?: string; renders?: unknown[] } | null;

export async function pipelineStatus() {
  const since = new Date(Date.now() - 7 * 86400_000);
  const [jobs, refs, rgs] = await Promise.all([
    db.job.findMany({ where: { OR: [{ status: { in: ["queued", "running", "deferred", "failed"] } }, { updatedAt: { gte: since } }] }, orderBy: { updatedAt: "desc" }, take: 60 }),
    db.reference.groupBy({ by: ["niche", "status"], _count: true }),
    db.referenceGroup.findMany({ orderBy: { position: "asc" } }),
  ]);
  return {
    now: new Date().toISOString(),
    jobs: jobs.map((j) => ({
      id: j.id, kind: j.kind, status: j.status, dueAt: j.dueAt, updatedAt: j.updatedAt, note: j.note, error: j.error,
      group: (j.payload as Payload)?.referenceGroup ?? null, accounts: (j.payload as Payload)?.handles?.length ?? null,
      finds: Array.isArray((j.result as Result)?.finds) ? (j.result as Result)!.finds!.length : null,
    })),
    references: refs.map((r) => ({ group: r.niche, status: r.status, count: r._count })),
    referenceGroups: rgs.map((r) => ({ name: r.name, accounts: r.handles.length, rankBy: r.rankBy, researched: Object.keys((r.researchedAt ?? {}) as object).length })),
  };
}

/** One row per job, newest first: what it is, how it went, and what it produced in short. */
export async function jobRows(a: { status?: string; kind?: string; limit?: number }) {
  const rows = await db.job.findMany({
    where: { ...(a.status ? { status: a.status } : {}), ...(a.kind ? { kind: a.kind } : {}) },
    orderBy: { createdAt: "desc" }, take: clamp(a.limit, 50, 300), include: { reference: { select: { num: true, url: true, handle: true, views: true } } },
  });
  const groups = new Map((await db.group.findMany({ select: { id: true, name: true } })).map((g) => [g.id, g.name]));
  return rows.map((j) => {
    const r = j.result as Result;
    return {
      id: j.id, kind: j.kind, status: j.status, created: j.createdAt.toISOString(), due: j.dueAt.toISOString(), updated: j.updatedAt.toISOString(),
      slot: j.slotAt?.toISOString() ?? null, group: j.groupId ? groups.get(j.groupId) ?? "removed group" : (j.payload as Payload)?.referenceGroup ?? null,
      reelId: j.reference ? refId(j.reference.num) : null, reel: j.reference?.url ?? null, reelViews: j.reference?.views ?? null, attempts: j.attempts, note: j.note, error: j.error, postId: j.postId,
      reelsRead: Array.isArray(r?.finds) ? r!.finds!.length : null, costCredits: r?.costCredits ?? null, renders: Array.isArray(r?.renders) ? r!.renders!.length : null,
    };
  });
}

export async function referenceRows(a: { group?: string; status?: string; limit?: number }) {
  const rows = await db.reference.findMany({
    where: { ...(a.group ? { niche: a.group } : {}), ...(a.status ? { status: a.status } : {}) },
    orderBy: { createdAt: "desc" }, take: clamp(a.limit, 100, 500),
  });
  return rows.map((r) => ({
    id: refId(r.num), group: r.niche, status: r.status, url: r.url, handle: r.handle, views: r.views, likes: r.likes, multiple: r.multiple,
    posted: r.postedAt?.toISOString() ?? null, source: r.source, added: r.createdAt.toISOString(), decided: r.decidedAt?.toISOString() ?? null, cleared: !!r.hiddenAt,
  }));
}

/** Every reel a research run read, most viewed first (the newest run of a group when none is named). */
export async function researchFinds(a: { jobId?: string; group?: string; limit?: number }) {
  const runs = await db.job.findMany({ where: { kind: "research", ...(a.jobId ? { id: a.jobId } : {}), result: { not: undefined } }, orderBy: { updatedAt: "desc" }, take: 40 });
  const run = runs.find((j) => (j.result as Result)?.finds && (!a.group || (j.payload as Payload)?.referenceGroup === a.group));
  if (!run) return [];
  return [...((run.result as Result)?.finds ?? [])].sort((x, y) => y.views - x.views).slice(0, clamp(a.limit, 200, 5000))
    .map((f) => ({ ...f, run: run.id, group: (run.payload as Payload)?.referenceGroup ?? null, url: `https://www.instagram.com/reel/${f.code}/` }));
}

export async function logRows(a: { area?: string; limit?: number }) {
  const rows = await db.log.findMany({ where: a.area ? { area: a.area } : {}, orderBy: { at: "desc" }, take: clamp(a.limit, 100, 500) });
  return rows.map((l) => ({ at: l.at.toISOString(), level: l.level, area: l.area, message: l.message }));
}
