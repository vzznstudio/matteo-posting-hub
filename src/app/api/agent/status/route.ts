import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";

// What the pipeline is doing, for any Claude session to answer "what's done?": open and recent jobs,
// review counts per reference group, and the last research run of each group.
export async function GET(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const since = new Date(Date.now() - 7 * 86400_000);
  const [jobs, refs, rgs] = await Promise.all([
    db.job.findMany({ where: { OR: [{ status: { in: ["queued", "running", "deferred", "failed"] } }, { updatedAt: { gte: since } }] }, orderBy: { updatedAt: "desc" }, take: 60 }),
    db.reference.groupBy({ by: ["niche", "status"], _count: true }),
    db.referenceGroup.findMany({ orderBy: { position: "asc" } }),
  ]);
  return NextResponse.json({
    now: new Date().toISOString(),
    jobs: jobs.map((j) => ({
      id: j.id, kind: j.kind, status: j.status, dueAt: j.dueAt, updatedAt: j.updatedAt, note: j.note, error: j.error,
      group: (j.payload as { referenceGroup?: string } | null)?.referenceGroup ?? null, accounts: (j.payload as { handles?: string[] } | null)?.handles?.length ?? null,
      finds: Array.isArray((j.result as { finds?: unknown[] } | null)?.finds) ? (j.result as { finds: unknown[] }).finds.length : null,
    })),
    references: refs.map((r) => ({ group: r.niche, status: r.status, count: r._count })),
    referenceGroups: rgs.map((r) => ({ name: r.name, accounts: r.handles.length, rankBy: r.rankBy, researched: Object.keys((r.researchedAt ?? {}) as object).length })),
  });
}
