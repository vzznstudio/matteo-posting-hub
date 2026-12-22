import "server-only";
import { db } from "./db";
import { findExtras, type ExtraPost } from "./extras";
import { creditsPerVideo, DEFAULT_ALLOT, type PlannerConfig, type PlanPost } from "./planner";
import { refId } from "./ids";

export type ExtraDTO = ExtraPost & { group: string; label: string; credits: number; fixed: boolean; status: string; generated: boolean; shared: boolean }; // generated: Claude makes the video; otherwise it was posted by hand and costs nothing. fixed: the booking says what it costs. shared: it posts a video made for another group, so it costs nothing itself

const costOf = (payload: unknown) => {
  const c = (payload as { credits?: unknown } | null)?.credits;
  return typeof c === "number" && Number.isFinite(c) && c >= 0 ? c : null;
};

/**
 * Posts on top of the weekly plan since `from`. Bookings are the video jobs, queue entries without a job (each at
 * the `credits` in the job's payload, or else what the Planner says a video of its group costs) and posts made by hand on the Create page, which cost no credits.
 * Reads only.
 */
export async function getExtras(from: Date, plan: PlanPost[], planner: PlannerConfig, tz: string, now = new Date()): Promise<ExtraDTO[]> {
  const [jobs, waiting, byHand, groups] = await Promise.all([
    db.job.findMany({
      where: { kind: "generate", groupId: { not: null }, slotAt: { gte: from }, status: { notIn: ["cancelled", "failed"] } },
      select: { id: true, groupId: true, slotAt: true, status: true, payload: true, referenceId: true },
    }),
    db.assignment.findMany({ where: { status: { in: ["planned", "made"] }, jobId: null, slotAt: { gte: from } }, select: { id: true, groupId: true, slotAt: true, referenceId: true, status: true, postId: true } }),
    db.post.findMany({
      where: { groupId: { in: [...new Set(plan.map((p) => p.key))] }, scheduledAt: { gte: from }, referenceId: null, carouselId: null, enabled: true, status: { notIn: ["draft", "failed"] } },
      select: { id: true, groupId: true, scheduledAt: true, status: true },
    }),
    db.group.findMany({ select: { id: true, name: true } }),
  ]);
  const linked = new Set(waiting.map((a) => a.postId));
  const hands = byHand.filter((p) => !linked.has(p.id)); // the post of a queue entry is counted there
  const shared = new Set(waiting.filter((a) => a.status === "made").map((a) => a.id)); // made without a video job of its own
  const name = new Map(groups.map((g) => [g.id, g.name]));
  const all = [
    ...jobs.map((j) => ({ id: j.id, groupId: j.groupId!, at: j.slotAt!, marked: (j.payload as { extra?: unknown } | null)?.extra === true, referenceId: j.referenceId, status: j.status, credits: costOf(j.payload) })),
    ...waiting.map((a) => ({ id: a.id, groupId: a.groupId, at: a.slotAt!, marked: false, referenceId: a.referenceId as string | null, status: a.status === "made" ? "done" : "queued", credits: a.status === "made" ? 0 : null })),
    ...hands.map((p) => ({ id: p.id, groupId: p.groupId!, at: p.scheduledAt!, marked: false, referenceId: null, status: p.status, credits: 0 })),
  ];
  const hand = new Set(hands.map((p) => p.id));
  const extras = findExtras(all, plan, tz, now);
  if (!extras.length) return [];
  const byId = new Map(all.map((x) => [x.id, x]));
  const refs = new Map((await db.reference.findMany({
    where: { id: { in: extras.map((e) => byId.get(e.id)!.referenceId).filter((x): x is string => !!x) } }, select: { id: true, num: true, handle: true },
  })).map((r) => [r.id, r]));
  return extras.map((e) => {
    const src = byId.get(e.id)!;
    const ref = src.referenceId ? refs.get(src.referenceId) : undefined;
    return {
      ...e, group: name.get(e.key) ?? "deleted group", status: src.status,
      label: ref ? `${refId(ref.num)}${ref.handle ? ` from @${ref.handle}` : ""}` : hand.has(e.id) ? "posted by hand" : "",
      generated: !hand.has(e.id), shared: shared.has(e.id),
      fixed: src.credits !== null,
      credits: src.credits ?? creditsPerVideo(planner.allot[e.key] ?? DEFAULT_ALLOT, planner.rates),
    };
  });
}
