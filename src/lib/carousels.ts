// The daily carousels: plan the day's, hand Claude what it needs, take the finished ones, and schedule them
// in English and Italian through the normal post path.
import { db, getSettings } from "./db";
import { log } from "./log";
import { createPost, PostError } from "./createPost";
import { AUTO_ACCOUNTS_PER_RUN, localDate, pickHandles } from "./pipeline";
import { CAROUSEL_MAX } from "./rules";
import { checkResult, cleanCarousels, daySlots, nextFree, type CarouselConfig } from "./carouselPlan";

export const CAROUSEL_REFS = "carousels"; // the reference group whose accounts are read for viral carousels
const COLLECT_DAYS = 7;
const OPEN = ["queued", "running", "deferred"];

export const getCarouselConfig = async () => cleanCarousels((await getSettings()).carousels);

/** Every 10 minutes: once a day a job per carousel of the day, and a fresh read of the reference accounts not read for a week. */
export async function runCarousels(now = new Date()) {
  const s = await getSettings(), c = cleanCarousels(s.carousels);
  if (!c.on || !c.enGroupId || !c.itGroupId) return 0;
  await queueCollect(now, s.timezone);
  // With approval on, the next set waits until every finished one has its answer, so nothing piles up.
  if (c.review) {
    const open = await db.carousel.findMany({ where: { status: { in: ["making", "review"] } }, select: { status: true, jobId: true } });
    if (open.some((x) => x.status === "review") || (await db.job.count({ where: { id: { in: open.map((x) => x.jobId!).filter(Boolean) }, status: { in: OPEN } } }))) return 0;
  }
  const { day, slots } = daySlots(c, now, s.timezone);
  const have = new Set((await db.carousel.findMany({ where: { day }, select: { n: true } })).map((x) => x.n));
  const todo = slots.filter((x) => !have.has(x.n));
  for (const [i, x] of todo.entries()) {
    await db.$transaction(async (tx) => {
      const row = await tx.carousel.create({ data: { day, n: x.n, slotAt: x.at } });
      const job = await tx.job.create({ data: { kind: "carousel", slotAt: x.at, dueAt: new Date(now.getTime() + i * 1000), payload: { carousel: row.num, day } } });
      await tx.carousel.update({ where: { id: row.id }, data: { jobId: job.id } });
    });
  }
  if (todo.length) await log("info", "carousels", `${day}: ${todo.length} carousels queued`);
  return todo.length;
}

/** Around noon in Italy, away from the night's research and videos, which use the same browser. */
async function queueCollect(now: Date, tz: string) {
  const m = localDate(now, tz).minute;
  if (m < 11 * 60 || m > 14 * 60) return;
  const rg = await db.referenceGroup.findUnique({ where: { name: CAROUSEL_REFS } });
  if (!rg?.handles.length) return;
  const read = (rg.researchedAt ?? {}) as Record<string, string>, old = now.getTime() - COLLECT_DAYS * 86400_000;
  const due = rg.handles.filter((h) => !read[h] || new Date(read[h]).getTime() < old);
  // One run a day at most; accounts a run didn't get to are still due the next day.
  if (!due.length || (await db.job.findFirst({ where: { kind: "collect", createdAt: { gt: new Date(now.getTime() - 20 * 3600_000) } } }))) return;
  const handles = pickHandles(due, read, AUTO_ACCOUNTS_PER_RUN);
  await db.job.create({ data: { kind: "collect", dueAt: now, payload: { referenceGroup: rg.name, handles } } });
  await log("info", "carousels", `Reading ${handles.length} of ${rg.handles.length} carousel reference accounts`);
}

/** Views and saves of the posts made from carousels, latest reading of each, by post. */
async function numbers(postIds: string[]) {
  const targets = await db.postTarget.findMany({ where: { postId: { in: postIds } }, include: { account: { select: { platform: true } }, stats: { orderBy: { day: "desc" }, take: 1 } } });
  const out = new Map<string, { status: string; views: number | null; likes: number | null; saves: number | null; shares: number | null; url: string | null }>();
  for (const t of targets.filter((x) => x.account.platform === "instagram")) {
    const r = t.stats[0];
    out.set(t.postId, { status: t.status, views: r?.views ?? null, likes: r?.likes ?? null, saves: r?.saves ?? null, shares: r?.shares ?? null, url: t.url });
  }
  return out;
}

/** What a carousel job gets on top of the usual context: itself, everything made before, and how that did. */
export async function carouselContext(jobId: string) {
  const [self, all, rg] = await Promise.all([
    db.carousel.findUnique({ where: { jobId } }),
    db.carousel.findMany({ where: { topic: { not: "" } }, orderBy: { num: "desc" }, take: 400 }),
    db.referenceGroup.findUnique({ where: { name: CAROUSEL_REFS } }),
  ]);
  const did = await numbers(all.flatMap((x) => [x.enPostId, x.itPostId]).filter((x): x is string => !!x));
  return {
    carousel: self && { num: self.num, day: self.day, slotAt: self.slotAt, feedback: self.feedback, previous: self.topic ? { topic: self.topic, format: self.format, hookEn: self.hookEn } : null },
    // Newest first. Rejected ones stay in: their topics don't come back, and the feedback counts for every later one.
    carousels: all.filter((x) => x.id !== self?.id).map((x) => ({
      num: x.num, day: x.day, status: x.status, topic: x.topic, format: x.format, coverStyle: x.coverStyle, hookEn: x.hookEn, hookIt: x.hookIt, feedback: x.feedback, inspiredBy: x.inspiredBy,
      english: x.enPostId ? did.get(x.enPostId) ?? null : null, italian: x.itPostId ? did.get(x.itPostId) ?? null : null,
    })),
    carouselAccounts: rg?.handles ?? [],
  };
}

/** Claude finished a carousel: checked, saved, and either waiting for a yes or scheduled. */
export async function finishCarousel(jobId: string, body: Record<string, unknown>) {
  const row = await db.carousel.findUnique({ where: { jobId } });
  if (!row) throw new Error("Not a carousel job");
  if (row.status !== "making") return { waiting: row.status === "review" }; // a repeated call
  const r = checkResult(body, CAROUSEL_MAX);
  const ids = [...new Set([...r.slidesEn, ...r.slidesIt])];
  const found = await db.media.count({ where: { id: { in: ids }, trashedAt: null, mime: "image/jpeg" } });
  if (found !== ids.length) throw new Error("Upload every slide as a JPEG first");
  await db.carousel.update({ where: { id: row.id }, data: { ...r, status: "review" } as never });
  const review = (await getCarouselConfig()).review;
  if (!review) await approveCarousel(row.id);
  await db.job.update({ where: { id: jobId }, data: { status: "done", leaseUntil: null, error: null, note: review ? `Carousel ${row.num} is ready and waits on the Carousels page` : `Carousel ${row.num} is scheduled` } });
  await log("info", "carousels", `Carousel ${row.num} (${r.topic.slice(0, 80)}) is ${review ? "waiting for approval" : "scheduled"}`);
  return { waiting: review };
}

const groupsOf = (c: CarouselConfig) => {
  if (!c.enGroupId || !c.itGroupId) throw new Error("Pick the English and the Italian group first");
  return { en: c.enGroupId, it: c.itGroupId };
};

/**
 * Schedule both languages at the planned time, or with `soon` right away (the Italian one still follows a few minutes later).
 * Safe to call again: a language that already has its post keeps it.
 */
export async function approveCarousel(id: string, soon = false) {
  const s = await getSettings(), c = cleanCarousels(s.carousels), g = groupsOf(c), now = new Date();
  // Whoever moves it out of review does the scheduling: a double click finds nothing to do.
  if (!(await db.carousel.updateMany({ where: { id, status: "review" }, data: { status: "scheduled", decidedAt: now } })).count) return db.carousel.findUnique({ where: { id } });
  const row = await db.carousel.findUniqueOrThrow({ where: { id } });
  try {
    const others = await db.carousel.findMany({ where: { id: { not: id }, status: { in: ["making", "review", "scheduled"] }, slotAt: { gte: now } }, select: { slotAt: true } });
    const at = row.enPostId ? row.slotAt : soon ? new Date(now.getTime() + 3 * 60_000) : nextFree(c, row.slotAt, others.map((o) => o.slotAt), now, s.timezone);
    if (at.getTime() !== row.slotAt.getTime()) await db.carousel.update({ where: { id }, data: { slotAt: at } });
    const soonest = Date.now() + 3 * 60_000;
    const send = async (lang: "en" | "it") => {
      const en = lang === "en", key = en ? "enPostId" : "itPostId";
      if (row[key]) return;
      const when = new Date(Math.max(at.getTime() + (en ? 0 : c.gapMin * 60_000), soonest));
      let postId: string | undefined;
      try {
        const post = await createPost({
          groupId: en ? g.en : g.it, format: "carousel", mode: "schedule", scheduledAt: when, carouselId: id,
          caption: en ? row.captionEn : row.captionIt, title: en ? row.titleEn : row.titleIt, mediaIds: en ? row.slidesEn : row.slidesIt,
        });
        postId = post?.id;
      } catch (e) {
        if (!(e instanceof PostError) || !e.id) throw e;
        postId = e.id; // the post is in the Queue; sending it failed and can be retried there
      }
      if (postId) await db.carousel.update({ where: { id }, data: { [key]: postId } });
    };
    await send("en");
    await send("it");
  } catch (e) {
    await db.carousel.update({ where: { id }, data: { status: "review" } });
    await log("error", "carousels", `Carousel ${row.num} could not be scheduled: ${(e as Error).message}`);
    throw e;
  }
  return db.carousel.findUnique({ where: { id } });
}

/** Approve everything that waits, in the order it was planned. */
export async function approveAll() {
  const rows = await db.carousel.findMany({ where: { status: "review" }, orderBy: { slotAt: "asc" }, select: { id: true } });
  for (const r of rows) await approveCarousel(r.id);
  return rows.length;
}

/** Not this one: it never posts, and its topic isn't used again. */
export async function rejectCarousel(id: string, note = "") {
  const row = await db.carousel.findUniqueOrThrow({ where: { id } });
  if (row.status !== "review") throw new Error("Only a carousel waiting for approval can be rejected");
  await db.carousel.update({ where: { id }, data: { status: "rejected", decidedAt: new Date(), ...addNote(row.feedback, note) } });
}

/** Make it again with a person's note. */
export async function remakeCarousel(id: string, note: string) {
  const row = await db.carousel.findUniqueOrThrow({ where: { id } });
  if (row.status !== "review" || !row.jobId) throw new Error("Only a carousel waiting for approval can be remade");
  if (!note.trim()) throw new Error("Say what to change");
  await db.$transaction([
    db.carousel.update({ where: { id }, data: { status: "making", ...addNote(row.feedback, note) } }),
    db.job.update({ where: { id: row.jobId }, data: { status: "queued", dueAt: new Date(), attempts: 0, error: null, note: `Remaking: ${note.trim().slice(0, 200)}` } }),
  ]);
}

/** A carousel whose job failed for good stops holding up the next day. */
export async function dropCarousel(id: string) {
  const row = await db.carousel.findUniqueOrThrow({ where: { id } });
  if (row.status !== "making") throw new Error("It is already made");
  if (row.jobId) await db.job.updateMany({ where: { id: row.jobId, status: { in: [...OPEN, "failed"] } }, data: { status: "cancelled", leaseUntil: null } });
  await db.carousel.update({ where: { id }, data: { status: "rejected", decidedAt: new Date() } });
}

export async function retryCarousel(id: string) {
  const row = await db.carousel.findUniqueOrThrow({ where: { id } });
  if (row.status !== "making" || !row.jobId) throw new Error("Nothing to retry");
  await db.job.updateMany({ where: { id: row.jobId, status: "failed" }, data: { status: "queued", dueAt: new Date(), attempts: 0, error: null } });
}

function addNote(feedback: unknown, note: string) {
  if (!note.trim()) return {};
  return { feedback: [...(Array.isArray(feedback) ? feedback : []), { note: note.trim().slice(0, 1000), at: new Date().toISOString() }] as never };
}

export type CarouselDTO = {
  id: string; num: number; day: string; slotAt: string; status: string; postStatus: string | null; error: string | null; note: string;
  topic: string; format: string; coverStyle: string; hookEn: string; hookIt: string; captionEn: string; captionIt: string; slidesEn: string[]; slidesIt: string[];
  inspiredBy: { url?: string; handle?: string; likes?: number; multiple?: number; whatWeTook?: string }[]; claims: { text?: string; source?: string }[]; feedback: { note: string; at: string }[];
  en: { views: number | null; likes: number | null; saves: number | null; url: string | null } | null; it: { views: number | null; likes: number | null; saves: number | null; url: string | null } | null;
};

export async function getCarousels(): Promise<{ config: CarouselConfig; timezone: string; groups: { id: string; name: string }[]; accounts: number; list: CarouselDTO[] }> {
  const [s, groups, rows, rg] = await Promise.all([
    getSettings(), db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true } }),
    db.carousel.findMany({ orderBy: { slotAt: "desc" }, take: 120 }), db.referenceGroup.findUnique({ where: { name: CAROUSEL_REFS }, select: { handles: true } }),
  ]);
  const postIds = rows.flatMap((x) => [x.enPostId, x.itPostId]).filter((x): x is string => !!x);
  const [did, posts, jobs, media] = await Promise.all([
    numbers(postIds), db.post.findMany({ where: { id: { in: postIds } }, select: { id: true, status: true } }),
    db.job.findMany({ where: { id: { in: rows.map((x) => x.jobId).filter((x): x is string => !!x) } }, select: { id: true, status: true, error: true, note: true } }),
    db.media.findMany({ where: { id: { in: rows.flatMap((x) => [...x.slidesEn, ...x.slidesIt]) } }, select: { id: true } }),
  ]);
  const post = new Map(posts.map((p) => [p.id, p.status])), job = new Map(jobs.map((j) => [j.id, j])), alive = new Set(media.map((m) => m.id));
  const urls = (ids: string[]) => ids.filter((id) => alive.has(id)).map((id) => `/media/${id}.jpg`);
  const list = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  // Both languages count: one that failed shows, even when the other is out.
  const worst = (a: (string | undefined)[]) => ["failed", "partial", "scheduled", "draft", "published"].find((x) => a.includes(x)) ?? null;
  return {
    config: cleanCarousels(s.carousels), timezone: s.timezone, groups, accounts: rg?.handles.length ?? 0,
    list: rows.map((x) => {
      const j = x.jobId ? job.get(x.jobId) : undefined;
      return {
        id: x.id, num: x.num, day: x.day, slotAt: x.slotAt.toISOString(), postStatus: worst([x.enPostId, x.itPostId].filter(Boolean).map((id) => post.get(id!))),
        status: x.status === "making" ? (j?.status === "failed" ? "failed" : j?.status === "running" ? "making" : "queued") : x.status, error: x.status === "making" ? j?.error ?? null : null, note: j?.note ?? "",
        topic: x.topic, format: x.format, coverStyle: x.coverStyle, hookEn: x.hookEn, hookIt: x.hookIt, captionEn: x.captionEn, captionIt: x.captionIt, slidesEn: urls(x.slidesEn), slidesIt: urls(x.slidesIt),
        inspiredBy: list(x.inspiredBy), claims: list(x.claims), feedback: list(x.feedback),
        en: x.enPostId ? did.get(x.enPostId) ?? null : null, it: x.itPostId ? did.get(x.itPostId) ?? null : null,
      };
    }),
  };
}
