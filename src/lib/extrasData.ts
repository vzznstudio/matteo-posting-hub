import "server-only";
import { db } from "./db";
import { findExtras, type ExtraPost } from "./extras";
import { DEFAULT_ALLOT, expectedCredits, postsOn, type PlannerConfig, type PlanPost, type RealCost } from "./planner";
import { localToUtc } from "./pipeline";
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
export async function getExtras(from: Date, plan: PlanPost[], planner: PlannerConfig, real: Record<string, RealCost>, tz: string, now = new Date()): Promise<ExtraDTO[]> {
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
      credits: src.credits ?? expectedCredits(planner.allot[e.key] ?? DEFAULT_ALLOT, planner.rates, real[e.key]),
    };
  });
}

export type HeldPost = { key: string; date: string; day: number; minute: number };

/**
 * Planned posts that don't happen because their day is kept for other folders (PlannerConfig.onlyDays). One that
 * already has its video booked still posts, so it isn't in here.
 */
export async function getHeld(plan: PlanPost[], planner: PlannerConfig, folderOf: Map<string, string | null>, tz: string): Promise<HeldPost[]> {
  const slots = Object.keys(planner.onlyDays).flatMap((date) => {
    const [y, m, d] = date.split("-").map(Number);
    const day = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    return plan.filter((p) => p.day === day && !postsOn(planner, folderOf.get(p.key) ?? null, date)).map((p) => ({ key: p.key, date, day, minute: p.minute, at: localToUtc(y, m, d, p.minute, tz) }));
  });
  if (!slots.length) return [];
  const where = { groupId: { in: [...new Set(slots.map((x) => x.key))] }, slotAt: { in: slots.map((x) => x.at) } };
  const [jobs, assigns] = await Promise.all([
    db.job.findMany({ where: { ...where, kind: "generate", status: { notIn: ["cancelled", "failed"] } }, select: { groupId: true, slotAt: true } }),
    db.assignment.findMany({ where: { ...where, status: { in: ["planned", "made"] } }, select: { groupId: true, slotAt: true } }),
  ]);
  const booked = new Set([...jobs, ...assigns].map((x) => `${x.groupId} ${x.slotAt!.getTime()}`));
  return slots.filter((x) => !booked.has(`${x.key} ${x.at.getTime()}`)).map(({ key, date, day, minute }) => ({ key, date, day, minute }));
}
