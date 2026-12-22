// Research > Pending queue: every picked reel as a card, with what happened to it on each profile (posting group)
// of its reference group. Pure, so it can be tested; src/lib/queueData.ts loads the rows.
import { bestFirst } from "./pipeline.ts";

/** posted · scheduled (video made, sent to the platforms) · making (has a slot, video not ready) · queued (no slot yet) · failed · off (this profile won't post it) */
export type ReelState = "posted" | "scheduled" | "making" | "queued" | "failed" | "off";
export type ReelProfileDTO = {
  groupId: string; name: string; state: ReelState; at: string | null; // when it posted or will post
  place: number | null; // queued: its place in this profile's queue
  note: string; platforms: { platform: string; status: string; url: string | null }[];
};
export type ReelCardDTO = {
  id: string; num: number; url: string; handle: string | null; views: number | null; summary: string; thumbUrl: string | null; status: string;
  section: "week" | "waiting" | "done"; seq: number | null; weekAt: string | null; postedAt: string | null; profiles: ReelProfileDTO[]; // postedAt: its latest post
};
/** One profile's week for one reference group. `open`: slots left this week with no reel chosen; `shared`: it also posts from other groups, so `open` is an estimate. */
export type QueueWeekDTO = { groupId: string; name: string; posted: number; coming: number; open: number; shared: boolean };
export type NicheQueueDTO = { niche: string; pending: number; cards: ReelCardDTO[]; week: QueueWeekDTO[] };

export type QueueRef = { id: string; num: number; niche: string; url: string; handle: string | null; views: number | null; score: number | null; summary: string; thumbUrl: string | null; status: string };
export type QueueGroup = { id: string; name: string; planned: boolean; on: boolean; mix: { rg: string; weight: number }[]; openSlots: number };
export type QueueAssignment = { groupId: string; referenceId: string; referenceGroup: string; status: string; slotAt: Date | null; jobId: string | null; postId: string | null; rolled: number; createdAt: Date };
export type QueuePost = { id: string; status: string; enabled: boolean; scheduledAt: Date | null; targets: { platform: string; enabled: boolean; status: string; url: string | null; postedAt: Date | null }[] };
export type QueueInput = {
  refs: QueueRef[]; groups: QueueGroup[]; assignments: QueueAssignment[]; posts: Map<string, QueuePost>; jobs: Map<string, string>; // job id -> status
  bad: Set<string | null>; // reels whose video never worked for anyone
  start: Date; end: Date; // the week on screen
};

/** Still going out on this profile. */
export const isComing = (s: ReelState) => s === "scheduled" || s === "making" || s === "queued";

function profileState(g: QueueGroup, refId: string, a: QueueAssignment | undefined, place: number | null, inp: QueueInput): ReelProfileDTO {
  const out = (state: ReelState, note: string, at: Date | null = null, p?: QueuePost): ReelProfileDTO => ({
    groupId: g.id, name: g.name, state, note, at: at?.toISOString() ?? null, place: state === "queued" ? place : null,
    platforms: (p?.targets ?? []).map((t) => ({ platform: t.platform, status: t.status, url: t.url })),
  });
  if (a?.status === "made") {
    const p = a.postId ? inp.posts.get(a.postId) : undefined;
    if (!p) return out("failed", "Video made, but its post is no longer in the Queue");
    const live = p.targets.filter((t) => t.status === "published");
    if (live.length) {
      const times = live.map((t) => t.postedAt?.getTime()).filter((t): t is number => t != null);
      return out("posted", "Posted", times.length ? new Date(Math.min(...times)) : p.scheduledAt, p);
    }
    if (p.status === "failed") return out("failed", "Sending failed: retry it in the Queue", p.scheduledAt, p);
    if (!p.enabled || p.status === "draft") return out("off", "Its post is switched off in the Queue", p.scheduledAt, p);
    if (p.targets.length && p.targets.every((t) => !t.enabled || t.status === "skipped")) return out("off", "Its accounts are switched off", p.scheduledAt, p);
    return out("scheduled", "Scheduled", p.scheduledAt, p);
  }
  if (a?.status === "skipped") return out("failed", "Making the video failed; its slot went to the next reel");
  if (!g.on) return out("off", "All accounts of this profile are switched off in Setup");
  if (a?.status === "planned") {
    const job = a.jobId ? inp.jobs.get(a.jobId) : undefined;
    if (job === "failed") return out("failed", "Making the video failed: see Pipeline", a.slotAt);
    return out("making", job === "running" ? "Video being made now" : job === "review" ? "Video waiting for your approval" : "Video not made yet", a.slotAt);
  }
  if (inp.bad.has(refId)) return out("failed", "Its video failed before, so it won't be tried again");
  if (!g.planned) return out("off", "This profile is not in the posting plan");
  return out("queued", "No date yet");
}

export function buildQueue(inp: QueueInput, niches: string[]): NicheQueueDTO[] {
  const { refs, groups, assignments, start, end } = inp;
  const byKey = new Map(assignments.map((a) => [`${a.groupId}:${a.referenceId}`, a]));
  const refById = new Map(refs.map((r) => [r.id, r]));
  const inWeek = (iso: string | null) => !!iso && iso >= start.toISOString() && iso < end.toISOString();

  return niches.map((niche) => {
    const members = groups.filter((g) => g.mix.some((m) => m.rg === niche && m.weight > 0));
    // Each profile's queue in the order planWeek takes from it: rolled over first, then the best reel, then the oldest pick.
    const places = new Map<string, number>();
    for (const g of members) {
      assignments.filter((a) => a.groupId === g.id && a.referenceGroup === niche && a.status === "queued" && refById.has(a.referenceId) && !inp.bad.has(a.referenceId))
        .sort((a, b) => b.rolled - a.rolled || bestFirst(refById.get(a.referenceId), refById.get(b.referenceId)) || a.createdAt.getTime() - b.createdAt.getTime())
        .forEach((a, i) => places.set(`${g.id}:${a.referenceId}`, i + 1));
    }

    const cards = refs.filter((r) => r.niche === niche).flatMap((r): (ReelCardDTO & { score: number | null })[] => {
      // A picked reel goes to every profile of its group; one made by hand only to those it was made for.
      const mine = groups.filter((g) => byKey.has(`${g.id}:${r.id}`) || (r.status === "selected" && members.includes(g)));
      const profiles = mine.map((g) => profileState(g, r.id, byKey.get(`${g.id}:${r.id}`), places.get(`${g.id}:${r.id}`) ?? null, inp));
      const weekAt = profiles.filter((p) => inWeek(p.at) && p.state !== "off").map((p) => p.at!).sort()[0] ?? null;
      const coming = profiles.some((p) => isComing(p.state));
      const postedAt = profiles.filter((p) => p.state === "posted").map((p) => p.at ?? "").sort().at(-1) ?? null;
      if (r.status !== "selected" && !weekAt && !coming && postedAt === null) return [];
      return [{
        id: r.id, num: r.num, url: r.url, handle: r.handle, views: r.views, summary: r.summary, thumbUrl: r.thumbUrl, status: r.status, score: r.score,
        section: weekAt ? "week" : coming ? "waiting" : "done", seq: null, weekAt, postedAt, profiles,
      }];
    });
    const first = (c: ReelCardDTO) => Math.min(...c.profiles.map((p) => (p.state === "queued" ? p.place ?? Infinity : isComing(p.state) ? 0 : Infinity)));
    const week = cards.filter((c) => c.section === "week").sort((a, b) => a.weekAt!.localeCompare(b.weekAt!) || a.num - b.num);
    const waiting = cards.filter((c) => c.section === "waiting").sort((a, b) => {
      const x = first(a), y = first(b);
      return (x === y ? 0 : x - y) || bestFirst(a, b) || a.num - b.num;
    });
    [...week, ...waiting].forEach((c, i) => { c.seq = i + 1; });
    const last = (c: ReelCardDTO) => c.profiles.map((p) => p.at ?? "").sort().at(-1) ?? "";
    const done = cards.filter((c) => c.section === "done").sort((a, b) => last(b).localeCompare(last(a)) || b.num - a.num);
    const sorted = [...week, ...waiting, ...done].map(({ score: _score, ...c }): ReelCardDTO => c);

    return {
      niche, cards: sorted,
      pending: sorted.filter((c) => c.profiles.some((p) => isComing(p.state))).length,
      week: members.filter((g) => g.planned && g.on).map((g) => {
        const here = week.flatMap((c) => c.profiles.filter((p) => p.groupId === g.id && inWeek(p.at)));
        const total = g.mix.reduce((a, m) => a + m.weight, 0) || 1;
        const share = (g.mix.find((m) => m.rg === niche)?.weight ?? 0) / total;
        return {
          groupId: g.id, name: g.name, posted: here.filter((p) => p.state === "posted").length, coming: here.filter((p) => isComing(p.state)).length,
          open: Math.round(g.openSlots * share), shared: share < 1,
        };
      }),
    };
  });
}

/** Two letters per profile for the dots on a card, different for each: Dreamtree Drama = DD; Stella Bennett and Sophie Benette = ST and SO. */
export function profileTags(profiles: { id: string; name: string }[]) {
  const clean = profiles.map((p) => ({ id: p.id, words: p.name.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean) }));
  const initials = (w: string[]) => (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? "?").slice(0, 2)).toUpperCase();
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const p of clean) {
    const plain = initials(p.words), w = (p.words[0] ?? "?").toUpperCase(), rest = p.words.slice(1).join("").toUpperCase();
    const clash = clean.filter((x) => initials(x.words) === plain).length > 1;
    const options = [...(clash ? [w.slice(0, 2)] : []), plain, ...[...w.slice(1) + rest].map((c) => w[0] + c), ...[..."123456789"].map((c) => w[0] + c)];
    const tag = options.find((o) => !used.has(o)) ?? plain;
    used.add(tag);
    out[p.id] = tag;
  }
  return out;
}
