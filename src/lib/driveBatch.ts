// "Post this Drive folder on that profile every five hours", asked for in chat.
// plan: reads the folder and works out the times; nothing is booked. book: after a person's yes, a timer copies the
// reels one by one and books each as a normal post, so they show in the Queue. stop: takes back what hasn't gone out.
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { createPost, PostError } from "./createPost";
import { db, getSettings } from "./db";
import { folderIdOf, openFile, readFolder, videoMime } from "./drive";
import { LEAD, lateSlot, parseEvery, parseStart, slots } from "./driveSlots";
import { log } from "./log";
import { retryFailed, unschedulePost } from "./publish";
import { isOffPanel } from "./rules";
import { ensureUploadDir, filePath } from "./storage";
import { byPlatform, PLATFORM_LABEL, PLATFORM_ORDER } from "./types";
import { makePreview, probe } from "./video";

const MAX_FILES = 200, MAX_SIZE = 1024 ** 3, TRIES = 3;
const RETRY_AFTER = 20 * 60_000; // Postiz takes 90 new posts an hour: a refused reel waits before it's sent again
const CAPTION_AHEAD = 24 * 3600_000; // captions are written a day before each reel, so 50 of them don't hold up the videos

const when = (at: Date, tz: string) => at.toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function findGroup(name: string) {
  const groups = await db.group.findMany({ include: { accounts: { include: { account: true } } }, orderBy: { position: "asc" } });
  const q = name.trim().replace(/^@/, "").toLowerCase();
  if (!q) throw new Error("Say which profile");
  const names = (g: (typeof groups)[number]) => [g.name, ...g.accounts.map((a) => a.account.handle ?? "")].map((x) => x.replace(/^@/, "").toLowerCase()).filter(Boolean);
  const exact = groups.filter((g) => names(g).includes(q));
  const found = exact.length ? exact : groups.filter((g) => names(g).some((x) => x.includes(q)));
  if (found.length !== 1) throw new Error(found.length ? `"${name}" could be ${found.map((g) => g.name).join(", ")}: say which one` : `No profile called "${name}". There are: ${groups.map((g) => g.name).join(", ")}`);
  if (isOffPanel(found[0])) throw new Error("GTA profiles are handled by another system");
  return found[0];
}

/** Files of these that this group already has: waiting in a booked folder, or posted or scheduled from one. */
async function alreadyOn(groupId: string, driveIds: string[]) {
  const items = await db.driveItem.findMany({ where: { driveId: { in: driveIds }, batch: { groupId, status: { not: "planned" } } }, include: { batch: { select: { status: true } } } });
  const live = new Set((await db.post.findMany({ where: { id: { in: items.map((i) => i.postId).filter((x) => x !== null) }, enabled: true }, select: { id: true } })).map((p) => p.id));
  return new Set(items.filter((i) => (i.postId ? live.has(i.postId) : i.batch.status === "booking" && i.status === "waiting")).map((i) => i.driveId));
}

export async function planFolder(b: { profile?: unknown; link?: unknown; every?: unknown; start?: unknown; only?: unknown; caption?: unknown }, now = new Date()) {
  const folderId = folderIdOf(String(b.link ?? ""));
  if (!folderId) throw new Error("Send the link of a Google Drive folder");
  const everyMinutes = parseEvery(b.every);
  const { timezone: tz } = await getSettings();
  const start = parseStart(b.start, tz, now);
  const group = await findGroup(String(b.profile ?? ""));

  const only = (Array.isArray(b.only) ? b.only : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const unknown = only.filter((p) => !group.accounts.some((a) => a.account.platform === p));
  if (unknown.length) throw new Error(`${group.name} has no ${unknown.join(", ")}`);
  const wanted = group.accounts.map((a) => a.account).filter((a) => !only.length || only.includes(a.platform)).sort(byPlatform);
  const on = wanted.filter((a) => a.active);
  if (!on.length) throw new Error(`Every account asked for on ${group.name} is switched off in Setup`);

  const folder = await readFolder(folderId);
  const had = await alreadyOn(group.id, folder.videos.map((v) => v.id));
  const files = folder.videos.filter((v) => !had.has(v.id));
  if (!files.length) throw new Error(had.size ? "Every reel in this folder is already booked or posted on this profile" : "No videos in this folder (MP4, MOV or WEBM, not inside another folder)");
  if (files.length > MAX_FILES) throw new Error(`${files.length} videos: at most ${MAX_FILES} at a time`);

  // Listed doesn't mean downloadable: try the first one, so a blocked folder is known before the yes.
  await (await openFile(files[0].id)).body.cancel().catch(() => {});

  const times = slots(start, everyMinutes, files.length);
  const batch = await db.driveBatch.create({
    data: {
      groupId: group.id, folderId, folderName: folder.name.slice(0, 200), everyMinutes, caption: String(b.caption ?? "").trim().slice(0, 5000),
      accounts: on.map((a) => a.id),
      items: { create: files.map((f, position) => ({ position, driveId: f.id, name: f.name.slice(0, 200), slotAt: times[position] })) },
    },
  });

  // Other posts of this profile that go out within an hour of one of these reels.
  const [from, to] = [new Date(start.getTime() - 3600_000), new Date(times.at(-1)!.getTime() + 3600_000)];
  const [posts, jobs] = await Promise.all([
    db.post.findMany({ where: { groupId: group.id, enabled: true, scheduledAt: { gte: from, lte: to } }, select: { scheduledAt: true } }),
    db.job.findMany({ where: { kind: "generate", groupId: group.id, postId: null, slotAt: { gte: from, lte: to }, status: { notIn: ["cancelled", "failed"] } }, select: { slotAt: true } }),
  ]);
  const others = [...posts.map((p) => p.scheduledAt!), ...jobs.map((j) => j.slotAt!)].sort((x, y) => x.getTime() - y.getTime());
  const near = others.filter((o) => times.some((t) => Math.abs(t.getTime() - o.getTime()) < 3600_000));
  const off = wanted.filter((a) => !a.active);
  const missing = PLATFORM_ORDER.filter((p) => !group.accounts.some((a) => a.account.platform === p)).map((p) => PLATFORM_LABEL[p]);
  const label = (a: { platform: string }) => PLATFORM_LABEL[a.platform] ?? a.platform;
  return {
    plan: batch.num, booked: false, profile: group.name, folder: folder.name, reels: files.length, everyMinutes, timezone: tz,
    platforms: on.map(label), first: when(times[0], tz), last: when(times.at(-1)!, tz),
    captions: batch.caption ? "the same caption on every reel" : "Claude writes one for each reel, a day before it goes out",
    notes: [
      ...(missing.length ? [`This profile has no ${missing.join(", ")}`] : []),
      ...(off.length ? [`Switched off in Setup, gets nothing: ${off.map(label).join(", ")}`] : []),
      ...(group.tiktokDraft && on.some((a) => a.platform === "tiktok") ? ["TikTok: these arrive as drafts and must be published in the TikTok app"] : []),
      ...(had.size ? [`Left out, already booked or posted on this profile: ${had.size}`] : []),
      ...(folder.other.length ? [`Left out, not a video: ${folder.other.slice(0, 5).join(", ")}${folder.other.length > 5 ? ` and ${folder.other.length - 5} more` : ""}`] : []),
      ...(folder.folders.length ? [`Not read, folders inside this one: ${folder.folders.slice(0, 5).join(", ")}`] : []),
      ...(others.length ? [`${others.length} other post${others.length === 1 ? "" : "s"} of this profile in the same period${near.length ? `, ${near.length} within an hour of one of these reels: ${near.slice(0, 5).map((d) => when(d, tz)).join("; ")}${near.length > 5 ? "..." : ""}` : ""}`] : []),
    ],
    times: files.map((f, i) => ({ reel: f.name, at: when(times[i], tz) })),
  };
}

const byNum = async (num: number) => {
  const b = Number.isSafeInteger(num) ? await db.driveBatch.findUnique({ where: { num }, include: { items: { orderBy: { position: "asc" } } } }) : null;
  if (!b) throw new Error("No plan with that number");
  return b;
};

/** The plan's accounts that are still in the profile and switched on. */
const accountsOf = async (b: { groupId: string; accounts: string[] }) =>
  db.groupAccount.findMany({ where: { groupId: b.groupId, accountId: { in: b.accounts }, account: { active: true } } });

export async function bookFolder(num: number, now = new Date()) {
  const b = await byNum(num);
  if (b.status === "booking" || b.status === "done") return folderStatus(num); // a second yes changes nothing
  if (b.status !== "planned") throw new Error(`Plan ${num} was stopped: make a new plan`);
  if (b.items[0].slotAt.getTime() < now.getTime() + 15 * 60_000) throw new Error("The first time of this plan is too close or has passed: make a new plan");
  if ((await alreadyOn(b.groupId, b.items.map((i) => i.driveId))).size) throw new Error("Some of these reels were booked in the meantime: make a new plan");
  // Book what the plan showed, or nothing.
  if ((await accountsOf(b)).length !== b.accounts.length) throw new Error("The accounts of this profile changed since the plan: make a new plan");
  const inFolder = new Set((await readFolder(b.folderId)).videos.map((v) => v.id));
  const planned = new Set([...b.items.map((i) => i.driveId), ...(await alreadyOn(b.groupId, [...inFolder]))]);
  if (b.items.some((i) => !inFolder.has(i.driveId)) || [...inFolder].some((id) => !planned.has(id))) throw new Error("The folder changed since the plan: make a new plan");
  const { count } = await db.driveBatch.updateMany({ where: { id: b.id, status: "planned" }, data: { status: "booking" } });
  if (!count) return folderStatus(num); // booked by another call just now
  await log("info", "drive", `Plan ${num}: booking ${b.items.length} reels from "${b.folderName}"`);
  void runDriveBatches().catch(() => {});
  return folderStatus(num);
}

export async function stopFolder(num: number) {
  const b = await byNum(num);
  if (b.status === "stopping" || b.status === "stopped") return folderStatus(num);
  await db.driveBatch.update({ where: { id: b.id }, data: { status: b.status === "planned" ? "stopped" : "stopping" } });
  await log("info", "drive", `Plan ${num}: stopped`);
  if (b.status !== "planned") void runDriveBatches().catch(() => {}); // the posts are pulled in the background
  return folderStatus(num);
}

export async function folderStatus(num?: number) {
  const { timezone: tz } = await getSettings();
  const batches = await db.driveBatch.findMany({ where: num === undefined ? { status: { not: "planned" } } : { num }, include: { items: { orderBy: { position: "asc" } } }, orderBy: { num: "desc" }, take: 20 });
  const [groups, posts] = await Promise.all([
    db.group.findMany({ where: { id: { in: batches.map((b) => b.groupId) } }, select: { id: true, name: true } }),
    db.post.findMany({ where: { id: { in: batches.flatMap((b) => b.items.map((i) => i.postId)).filter((x) => x !== null) } }, select: { id: true, status: true, enabled: true, scheduledAt: true } }),
  ]);
  const post = new Map(posts.map((p) => [p.id, p]));
  return batches.map((b) => {
    const of = (s: string) => b.items.filter((i) => i.postId && post.get(i.postId)?.status === s);
    const next = b.status === "stopped" ? [] : b.items.map((i) => (i.postId ? post.get(i.postId) : i.status === "waiting" ? { status: "waiting", scheduledAt: i.slotAt } : undefined))
      .filter((p) => p?.scheduledAt && ["waiting", "scheduled", "partial"].includes(p.status) && p.scheduledAt.getTime() > Date.now()).map((p) => p!.scheduledAt!.getTime());
    return {
      plan: b.num, status: b.status, profile: groups.find((g) => g.id === b.groupId)?.name ?? "deleted profile", folder: b.folderName, everyMinutes: b.everyMinutes,
      reels: b.items.length, notYetBooked: b.items.filter((i) => i.status === "waiting").length,
      scheduled: of("scheduled").length, published: of("published").length, partlyPublished: of("partial").length, failedOnPlatforms: of("failed").length,
      next: next.length ? when(new Date(Math.min(...next)), tz) : null, last: next.length ? when(new Date(Math.max(...next)), tz) : null,
      problems: b.items.filter((i) => i.error).map((i) => ({ reel: i.name, at: when(i.slotAt, tz), problem: i.error })),
    };
  });
}

/** Copies one Drive file into the hub's uploads, like an upload by hand. */
async function copyFile(f: { driveId: string; name: string }) {
  await ensureUploadDir();
  const { body, size } = await openFile(f.driveId);
  const fileName = randomUUID() + path.extname(f.name).toLowerCase();
  const part = filePath(`${fileName}.part`); // cleanup removes a forgotten .part after a day
  let got = 0;
  const limit = new Transform({ transform(c, _e, done) { got += c.length; done(got > MAX_SIZE ? new Error("The file is larger than 1 GB") : null, c); } });
  try {
    await pipeline(Readable.fromWeb(body as never), limit, fs.createWriteStream(part));
    if (!got || (size && size !== got)) throw new Error("The copy from Google Drive was cut off");
    const p = await probe(part).catch(() => null);
    if (!p?.duration || !p.width) throw new Error("This file isn't a video that can be played");
    fs.renameSync(part, filePath(fileName));
    const media = await db.media.create({ data: { fileName, originalName: f.name, mime: videoMime(f.name)!, size: BigInt(got), width: p.width, height: p.height, duration: p.duration } });
    await makePreview(filePath(fileName), filePath(`${media.id}.preview.mp4`)).catch(() => {}); // one at a time: the server is small
    return media.id;
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw e;
  }
}

const isStopped = async (id: string) => !["booking", "done"].includes((await db.driveBatch.findUnique({ where: { id }, select: { status: true } }))?.status ?? "");

async function bookItem(b: { id: string; num: number; groupId: string; caption: string; accounts: string[] }, item: { id: string; driveId: string; name: string; slotAt: Date; tries: number; mediaId: string | null }) {
  const save = (data: object) => db.driveItem.update({ where: { id: item.id }, data });
  try {
    const mediaId = item.mediaId ?? (await copyFile(item));
    if (!item.mediaId) await save({ mediaId });
    if (await isStopped(b.id)) return;
    // A restart between making the post and noting it here: use that post.
    let post: { id: string; status: string } | null = await db.post.findFirst({ where: { groupId: b.groupId, media: { some: { mediaId } } }, select: { id: true, status: true } });
    post ??= await createPost({
      groupId: b.groupId, format: "reel", caption: b.caption, mediaIds: [mediaId], scheduledAt: item.slotAt, mode: "schedule",
      excludedAccountIds: (await db.groupAccount.findMany({ where: { groupId: b.groupId, accountId: { notIn: b.accounts } } })).map((a) => a.accountId), captionDueAt: new Date(item.slotAt.getTime() - CAPTION_AHEAD),
    }).catch((e) => { if (e instanceof PostError && e.id) return { id: e.id, status: "failed" }; throw e; });
    const ok = post?.status === "scheduled" || post?.status === "published";
    await save({ postId: post!.id, status: ok ? "booked" : "retry", tries: 0, error: ok ? null : "A platform refused it; it's sent again by itself" });
  } catch (e) {
    const tries = item.tries + 1;
    const msg = (e as Error).message.slice(0, 500);
    await save({ tries, error: msg, status: tries >= TRIES ? "failed" : "waiting" });
    await log(tries >= TRIES ? "error" : "warn", "drive", `Plan ${b.num}: "${item.name}" not booked (try ${tries} of ${TRIES}): ${msg}`);
  }
}

/** A booked reel that a platform refused (Postiz busy, a hiccup): send it there again while its time is ahead. */
async function resend(num: number, item: { id: string; name: string; tries: number; postId: string | null; slotAt: Date }) {
  const tries = item.tries + 1;
  let ok = false;
  if (item.slotAt.getTime() > Date.now() + 5 * 60_000) ok = (await retryFailed(item.postId!).catch(() => null))?.status === "scheduled";
  const over = ok || tries >= TRIES || item.slotAt.getTime() < Date.now() + RETRY_AFTER;
  await db.driveItem.update({ where: { id: item.id }, data: { tries, status: over ? "booked" : "retry", error: ok ? null : "A platform refused it: see the Queue" } });
  if (over && !ok) await log("error", "drive", `Plan ${num}: "${item.name}" still fails on a platform; retry it in the Queue`);
}

/** Takes back every post of a stopped folder that hasn't gone out. What a platform won't give back is tried again next time. */
async function pullBack(b: { id: string; num: number }) {
  const items = await db.driveItem.findMany({ where: { batchId: b.id } });
  const posts = await db.post.findMany({ where: { id: { in: items.map((i) => i.postId).filter((x) => x !== null) }, enabled: true, scheduledAt: { gt: new Date() } }, select: { id: true } });
  let failed = 0;
  for (const p of posts) {
    await unschedulePost(p.id).catch(async (e) => { failed++; await log("warn", "drive", `Plan ${b.num}: a post couldn't be taken back yet: ${(e as Error).message.slice(0, 200)}`, p.id); });
  }
  await db.job.updateMany({ where: { kind: "caption", postId: { in: posts.map((p) => p.id) }, status: { in: ["queued", "deferred"] } }, data: { status: "cancelled", note: "The folder was stopped" } });
  if (failed) return;
  await db.driveItem.updateMany({ where: { batchId: b.id, status: { in: ["waiting", "retry"] } }, data: { status: "skipped", error: null } });
  await db.driveBatch.update({ where: { id: b.id }, data: { status: "stopped" } });
}

let busy = false;

/** Called every 3 minutes: finishes stopped folders, then books one reel (at most 20 an hour, under Postiz's limit). */
export async function runDriveBatches() {
  if (busy) return;
  busy = true;
  try {
    for (const b of await db.driveBatch.findMany({ where: { status: "stopping" } })) await pullBack(b);
    for (const b of await db.driveBatch.findMany({ where: { status: "booking" }, orderBy: { num: "asc" } })) {
      const again = await db.driveItem.findFirst({ where: { batchId: b.id, status: "retry", updatedAt: { lt: new Date(Date.now() - RETRY_AFTER) } }, orderBy: { slotAt: "asc" } });
      if (again) { await resend(b.num, again); break; }
      const item = await db.driveItem.findFirst({ where: { batchId: b.id, status: "waiting" }, orderBy: { slotAt: "asc" } });
      if (item) {
        if (item.slotAt.getTime() < Date.now() + LEAD / 2) {
          const last = await db.driveItem.findFirstOrThrow({ where: { batchId: b.id }, orderBy: { slotAt: "desc" } });
          item.slotAt = lateSlot(last.slotAt, b.everyMinutes, new Date());
          await db.driveItem.update({ where: { id: item.id }, data: { slotAt: item.slotAt } });
          await log("warn", "drive", `Plan ${b.num}: "${item.name}" wasn't ready in time and moved to the end`);
        }
        await bookItem(b, item);
        break;
      }
      if (!(await db.driveItem.count({ where: { batchId: b.id, status: "retry" } }))) {
        await db.driveBatch.updateMany({ where: { id: b.id, status: "booking" }, data: { status: "done" } });
        await log("info", "drive", `Plan ${b.num}: every reel is booked`);
      }
    }
    // Stopped while a reel was being booked: take that one back too.
    for (const b of await db.driveBatch.findMany({ where: { status: "stopping" } })) await pullBack(b);
  } finally {
    busy = false;
  }
}
