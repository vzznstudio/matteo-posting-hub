import "server-only";
import { db } from "./db";
import { realCosts, type PlannerConfig, type RealCost } from "./planner";

const DAYS_BACK = 30;

/** Per group, what its finished videos of the last 30 days really cost, images included. One-off extras don't count. */
export async function getRealCosts(planner: PlannerConfig, now = new Date()): Promise<Record<string, RealCost>> {
  const jobs = (await db.job.findMany({
    where: { kind: "generate", status: { in: ["done", "review"] }, groupId: { not: null }, updatedAt: { gte: new Date(now.getTime() - DAYS_BACK * 86400_000) } },
    select: { id: true, groupId: true, payload: true },
  })).filter((j) => (j.payload as { extra?: unknown } | null)?.extra !== true);
  const uses = await db.creditUse.findMany({ where: { jobId: { in: jobs.map((j) => j.id) } }, select: { jobId: true, kind: true, credits: true, seconds: true, at: true } });
  return realCosts(jobs.flatMap((j) => {
    const mine = uses.filter((u) => u.jobId === j.id);
    if (!mine.length) return [];
    return [{
      groupId: j.groupId!, at: new Date(Math.min(...mine.map((u) => u.at.getTime()))), credits: mine.reduce((n, u) => n + u.credits, 0),
      seconds: mine.reduce((n, u) => n + (u.kind === "video" ? u.seconds ?? 0 : 0), 0),
    }];
  }), planner.allot);
}
