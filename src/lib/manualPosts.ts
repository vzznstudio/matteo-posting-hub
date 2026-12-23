import "server-only";
import { db, getSettings } from "./db";
import { isoDay } from "./extras";
import { localDate, localToUtc } from "./pipeline";
import { isOffPanel } from "./rules";

/** One manual post. status: the post's own, or "waiting" for a reel of a booked Drive folder that isn't in the Queue yet. */
export type ManualPost = { id: string; groupId: string; group: string; date: string; minute: number; title: string; status: string; plan: number | null };
/** A Google Drive folder that is being booked or is booked. plan: the number people and Claude use for it. */
export type ManualFolder = { plan: number; group: string; name: string; everyMinutes: number; reels: number; waiting: number; from: string; to: string };

/**
 * The posts that don't come from research: made on the Create page, by the system manager, or from a Drive folder.
 * They have a plan of their own, apart from the video plan and its credits. Same rule as the Statistics page's Manual
 * filter (no reference reel), minus the posts of the research queue that just aren't linked to their reel. Reads only.
 */
export async function getManualPosts(now = new Date()) {
  const { timezone: tz } = await getSettings();
  const t = localDate(now, tz);
  const from = localToUtc(t.y, t.m, t.d - 60, 0, tz);
  const [posts, folders, groups] = await Promise.all([
    db.post.findMany({
      where: { groupId: { not: null }, scheduledAt: { gte: from }, referenceId: null, carouselId: null, enabled: true, status: { not: "draft" } },
      select: { id: true, groupId: true, scheduledAt: true, status: true, title: true, caption: true, media: { take: 1, orderBy: { position: "asc" }, select: { media: { select: { originalName: true } } } } },
    }),
    db.driveBatch.findMany({ where: { status: { in: ["booking", "done"] } }, include: { items: { orderBy: { slotAt: "asc" } } }, orderBy: { num: "asc" } }),
    db.group.findMany({ select: { id: true, name: true } }),
  ]);
  const queued = new Set((await db.assignment.findMany({ where: { postId: { in: posts.map((p) => p.id) } }, select: { postId: true } })).map((a) => a.postId));
  const name = new Map(groups.filter((g) => !isOffPanel(g)).map((g) => [g.id, g.name]));
  const planOf = new Map(folders.flatMap((f) => f.items.flatMap((i) => (i.postId ? [[i.postId, f.num] as const] : []))));
  const on = (at: Date) => { const l = localDate(at, tz); return { date: isoDay(l.y, l.m, l.d), minute: l.minute }; };

  const list: ManualPost[] = [
    ...posts.filter((p) => !queued.has(p.id)).map((p) => ({
      id: p.id, groupId: p.groupId!, ...on(p.scheduledAt!), status: p.status, plan: planOf.get(p.id) ?? null,
      title: p.title.trim() || p.caption.trim().split("\n")[0].slice(0, 120) || p.media[0]?.media.originalName || "No title",
    })),
    ...folders.filter((f) => f.status === "booking").flatMap((f) => f.items.filter((i) => i.status === "waiting" && !i.postId)
      .map((i) => ({ id: i.id, groupId: f.groupId, ...on(i.slotAt), status: "waiting", plan: f.num, title: i.name }))),
  ].flatMap((p) => (name.has(p.groupId) ? [{ ...p, group: name.get(p.groupId)! }] : [])).sort((a, b) => a.date.localeCompare(b.date) || a.minute - b.minute);

  // Folders with a reel still ahead.
  const ahead = folders.filter((f) => name.has(f.groupId) && f.items.length && f.items.at(-1)!.slotAt > now).map((f): ManualFolder => ({
    plan: f.num, group: name.get(f.groupId)!, name: f.folderName, everyMinutes: f.everyMinutes, reels: f.items.length,
    waiting: f.items.filter((i) => i.status === "waiting").length, from: on(f.items[0].slotAt).date, to: on(f.items.at(-1)!.slotAt).date,
  }));
  return { posts: list, folders: ahead, today: isoDay(t.y, t.m, t.d) };
}
