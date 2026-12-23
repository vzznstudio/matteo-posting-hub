import "server-only";
import fs from "node:fs";
import { Prisma } from "@prisma/client";
// What the system manager can change (POST /api/manager/do/<what>), each after a yes from Matteo in the chat. This list is the
// limit: no deletes, no "publish now", no settings, no accounts. Every change is written to the Logs page.
import { addReel, ReelError } from "./addReel";
import { approveCarousel, rejectCarousel, remakeCarousel } from "./carousels";
import { getRealCosts } from "./costs";
import { createPost, PostError } from "./createPost";
import { db, getSettings } from "./db";
import { bookFolder, stopFolder } from "./driveBatch";
import { log } from "./log";
import { cleanShortId, matchProfile, parseTime, Refused, shortId, whyFixed, type Do } from "./managerRules";
import { findJob, findPost, drive, findProfile, getProfiles, jobView, postView, when } from "./managerSee";
import { parseHandles } from "./pipeline";
import { setMakeVideos } from "./plan";
import { cleanPlanner, DEFAULT_ALLOT, expectedCredits, FREQUENCIES } from "./planner";
import { bakeReel, pushPost, retryFailed, unschedulePost } from "./publish";
import { isPreviewHost, volume } from "./sounds";
import { filePath } from "./storage";
import { PLATFORM_ORDER, type Track } from "./types";

type Body = Record<string, unknown>;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const MAX_HANDLES = 200;

const note = (message: string, postId?: string) => log("info", "manager", message, postId);

/** The sound to put on a reel, as `see sounds` gave it. Null when none was asked for. */
function pickedSound(b: Body): Track | null {
  if (!b.sound) return null;
  const s = b.sound as Record<string, unknown>;
  const t = { id: text(s.id, 60), title: text(s.title, 200), artist: text(s.artist, 200), image: text(s.image, 2000), previewUrl: text(s.previewUrl, 4000) };
  if (!t.id || !isPreviewHost(t.previewUrl)) throw new Refused("Pick a sound from `hub see sounds` first");
  const music = volume(b.music, 50), original = volume(b.original, 100);
  if (music === null || original === null) throw new Refused("A volume is a number from 0 to 100");
  return { ...t, audio_volume: music, video_volume: original };
}

/** Other posts of the profile close to that time, so the manager can say so. */
async function nearby(groupId: string | null, at: Date, tz: string, except?: string) {
  if (!groupId) return {};
  const rows = await db.post.findMany({ where: { groupId, enabled: true, id: { not: except }, scheduledAt: { gte: new Date(at.getTime() - 3600_000), lte: new Date(at.getTime() + 3600_000) } }, select: { scheduledAt: true } });
  return rows.length ? { warning: `The same profile also posts at ${rows.map((r) => when(r.scheduledAt, tz)).join(", ")}` } : {};
}

async function changeable(id: unknown) {
  const p = await findPost(id), why = whyFixed(p);
  if (why) throw new Refused(why);
  return p;
}
const after = async (id: string, tz: string) => ({ post: postView(await findPost(id), tz, true) });

export async function act(what: Do, b: Body): Promise<object> {
  const tz = (await getSettings()).timezone;
  switch (what) {
    case "retry": {
      const p = await findPost(b.post), platform = text(b.platform, 20).toLowerCase();
      if (!PLATFORM_ORDER.includes(platform)) throw new Refused(`Which platform? ${PLATFORM_ORDER.join(", ")}`);
      if (!p.enabled) throw new Refused("That post is paused");
      const failed = p.targets.filter((t) => t.account.platform === platform && t.enabled && t.status === "failed");
      if (failed.length !== 1) throw new Refused(failed.length ? "Two accounts of that platform failed: retry it in the panel" : `It hasn't failed on ${platform}`);
      if (!failed[0].account.active) throw new Refused("That account is switched off in Setup");
      await note(`Retrying ${platform} for ${p.group?.name}`, p.id);
      await retryFailed(p.id, failed[0].accountId);
      return after(p.id, tz);
    }
    case "pause": {
      const p = await changeable(b.post);
      if (!p.enabled) throw new Refused("It is already paused");
      await unschedulePost(p.id);
      await note(`Paused the post of ${p.group?.name}`, p.id);
      return after(p.id, tz);
    }
    case "resume": {
      const p = await changeable(b.post);
      if (p.enabled) throw new Refused("It isn't paused");
      if (p.scheduledAt!.getTime() < Date.now() + 5 * 60_000) throw new Refused("Its time has passed: move it to a new time first");
      await db.post.update({ where: { id: p.id }, data: { enabled: true } });
      await pushPost(p.id, "schedule");
      await note(`Put back the post of ${p.group?.name}`, p.id);
      return after(p.id, tz);
    }
    case "move": {
      const p = await changeable(b.post), at = parseTime(b.time, tz);
      const near = await nearby(p.groupId, at, tz, p.id);
      await db.post.update({ where: { id: p.id }, data: { scheduledAt: at } });
      if (p.enabled) await pushPost(p.id, "schedule");
      await note(`Moved the post of ${p.group?.name} from ${when(p.scheduledAt, tz)} to ${when(at, tz)}`, p.id);
      return { ...(await after(p.id, tz)), ...near };
    }
    case "edit": {
      const p = await changeable(b.post);
      const caption = text(b.caption, 5000), title = text(b.title, 100);
      if (!caption && !title) throw new Refused("Give a new caption or a new title");
      await db.post.update({ where: { id: p.id }, data: { ...(caption ? { caption } : {}), ...(title ? { title } : {}) } });
      if (p.enabled) await pushPost(p.id, "schedule");
      await note(`Changed the ${[caption && "caption", title && "title"].filter(Boolean).join(" and ")} of the post of ${p.group?.name}`, p.id);
      return after(p.id, tz);
    }
    case "sound": {
      const p = await changeable(b.post), music = pickedSound(b);
      if (p.format !== "reel") throw new Refused("Only a video can have a sound");
      const blend = (await db.group.findUnique({ where: { id: p.groupId ?? "" }, select: { blendSound: true } }))?.blendSound;
      let bakedFile: string | null = null;
      try { if (music && blend) bakedFile = await bakeReel(p.media[0].media, music); } catch (e) { throw new Refused((e as Error).message); }
      await db.post.update({ where: { id: p.id }, data: { music: music ?? Prisma.DbNull, bakedFile } });
      if (p.enabled) await pushPost(p.id, "schedule");
      if (p.bakedFile) fs.rmSync(filePath(p.bakedFile), { force: true });
      await note(music ? `Put "${music.title}" (${music.artist}) on the post of ${p.group?.name}` : `Took the sound off the post of ${p.group?.name}`, p.id);
      return { ...(await after(p.id, tz)), ...(music && !blend ? { note: "This profile doesn't mix sounds into the video, so only Instagram gets it" } : {}) };
    }
    case "cancel-job": {
      const j = await findJob(b.job);
      if (!["generate", "research"].includes(j.kind)) throw new Refused("Only video and research jobs can be stopped here");
      if (await db.creditUse.count({ where: { jobId: j.id } }) || (j.payload as { render?: unknown } | null)?.render) throw new Refused("It has already spent credits, so it is left to finish");
      // Only while it still waits: the runner may have just taken it.
      const { count } = await db.job.updateMany({ where: { id: j.id, status: { in: ["queued", "deferred"] } }, data: { status: "cancelled", leaseUntil: null } });
      if (!count) throw new Refused(`It is ${j.status}, so it can't be stopped`);
      await note(`Stopped the ${j.kind} job ${shortId(j.id)}`);
      return jobAfter(j.id, tz);
    }
    case "retry-job": {
      const j = await findJob(b.job);
      if (!["generate", "research", "caption"].includes(j.kind)) throw new Refused("Only video, research and caption jobs can be run again here");
      if (j.kind === "generate") {
        if (!j.slotAt || j.slotAt.getTime() < Date.now() + 2 * 3600_000) throw new Refused("Its posting time has passed or is less than 2 hours away");
        const mine = await db.assignment.findFirst({ where: { jobId: j.id } });
        if (mine?.status === "skipped" || (await db.job.count({ where: { payload: { path: ["swappedFrom"], equals: j.id } } }))) throw new Refused("Its slot already went to another reel");
      }
      const { count } = await db.job.updateMany({ where: { id: j.id, status: "failed" }, data: { status: "queued", dueAt: new Date(), attempts: 0, error: null } });
      if (!count) throw new Refused(`It is ${j.status}: only a failed job can run again`);
      await note(`Running the ${j.kind} job ${shortId(j.id)} again`);
      return jobAfter(j.id, tz);
    }
    case "carousel": {
      const num = Number(b.number), action = text(b.action, 10), why = text(b.note, 1000);
      const c = Number.isInteger(num) ? await db.carousel.findUnique({ where: { num } }) : null;
      if (!c) throw new Refused(`No carousel ${text(String(b.number ?? ""), 10)}`);
      if (c.status !== "review") throw new Refused(`Carousel ${num} isn't waiting for a decision (${c.status})`);
      if (action === "approve") await approveCarousel(c.id);
      else if (action === "reject") await rejectCarousel(c.id, why);
      else if (action === "remake") {
        if (!why) throw new Refused("Say what to change");
        await remakeCarousel(c.id, why);
      } else throw new Refused("approve, remake or reject?");
      await note(`Carousel ${num}: ${action}${why ? ` (${why.slice(0, 200)})` : ""}`);
      const now = await db.carousel.findUniqueOrThrow({ where: { id: c.id } });
      return { carousel: { number: num, status: now.status, english: when(now.slotAt, tz), posts: [now.enPostId, now.itPostId].filter(Boolean).map((id) => shortId(id!)) } };
    }
    case "add-reel": {
      const ref = await addReel(b.link, b.niche, "week");
      await note(`Added reel #${ref.num} to ${ref.niche}`);
      return { reel: `#${ref.num}`, niche: ref.niche, link: ref.url };
    }
    case "add-accounts": {
      const name = text(b.niche, 40).toLowerCase(), { handles, bad } = parseHandles(text(b.handles, 5000));
      if (bad.length) throw new Refused(`Not Instagram accounts: ${bad.slice(0, 5).join(", ")}`);
      const rg = await db.referenceGroup.findUnique({ where: { name } });
      if (!rg) throw new Refused(`No niche "${name}"`);
      const add = handles.filter((h) => !rg.handles.includes(h));
      if (!add.length) throw new Refused("Those accounts are already in the list");
      if (rg.handles.length + add.length > MAX_HANDLES) throw new Refused(`A niche holds up to ${MAX_HANDLES} accounts; ${name} has ${rg.handles.length}`);
      await db.referenceGroup.update({ where: { id: rg.id }, data: { handles: { push: add } } });
      await note(`Added to ${name}: ${add.map((h) => `@${h}`).join(", ")}`);
      return { niche: name, added: add, accounts: rg.handles.length + add.length };
    }
    case "posts-per-week": {
      const g = await findProfile(b.profile), n = Number(b.posts);
      if (b.posts === undefined || b.posts === "" || !FREQUENCIES.includes(n)) throw new Refused("Posts a week go from 0 (paused) to 14");
      const planner = cleanPlanner((await getSettings()).planner);
      const old = planner.allot[g.id] ?? DEFAULT_ALLOT;
      if (!g.folderId || !planner.folderIds.includes(g.folderId) || old.type === "manual" || !g.mix.some((m) => m.weight > 0)) throw new Refused(`${g.name} has no automatic posting. Mohitaksh can set it up`);
      planner.allot[g.id] = { ...old, perWeek: n };
      const each = expectedCredits(old, planner.rates, (await getRealCosts(planner))[g.id]);
      await db.settings.update({ where: { id: 1 }, data: { planner } });
      await note(`${g.name}: ${old.perWeek} to ${n} posts a week`);
      return { profile: g.name, before: old.perWeek, now: n, creditsPerWeekBefore: each * old.perWeek, creditsPerWeekNow: each * n, applies: "to days that aren't planned yet" };
    }
    case "videos": {
      if (b.on !== true && b.on !== false) throw new Refused("on or off?");
      const r = await setMakeVideos(b.on);
      await note(`Making videos turned ${b.on ? "on" : "off"}`);
      return { makingVideos: b.on, videosQueued: r.jobs, videosCancelled: r.stopped };
    }
    case "schedule": {
      const g = await findProfile(b.profile), at = parseTime(b.time, tz);
      const caption = text(b.caption, 5000), title = text(b.title, 100);
      if (!caption || !title) throw new Refused("A post needs a caption and a title"); // without them the hub would have another Claude write them
      const mediaIds = Array.isArray(b.media) ? b.media.map(String) : [];
      const only = Array.isArray(b.platforms) && b.platforms.length ? b.platforms.map((x) => String(x).toLowerCase()) : PLATFORM_ORDER;
      const unknown = only.filter((x) => !g.accounts.some((a) => a.platform === x && a.active));
      if (Array.isArray(b.platforms) && unknown.length) throw new Refused(`${g.name} has no active account on ${unknown.join(", ")}`);
      const media = await db.media.findMany({ where: { id: { in: mediaIds }, source: "upload", trashedAt: null }, select: { mime: true } });
      if (!mediaIds.length || media.length !== mediaIds.length) throw new Refused("Upload the files first");
      if (await db.post.count({ where: { groupId: g.id, media: { some: { mediaId: { in: mediaIds } } } } })) throw new Refused(`${g.name} already has a post with this file: look at the queue`);
      const music = pickedSound(b);
      if (music && !(media.length === 1 && media[0].mime.startsWith("video/"))) throw new Refused("Only a video can have a sound");
      const near = await nearby(g.id, at, tz);
      let id: string | undefined, problem: string | undefined;
      try {
        id = (await createPost({
          groupId: g.id, format: media.length === 1 && media[0].mime.startsWith("video/") ? "reel" : "carousel", mode: "schedule", scheduledAt: at, caption, title, mediaIds, music,
          // Accounts of another system in the same group are never posted to.
          excludedAccountIds: await notThese(g.id, g.accounts.filter((a) => only.includes(a.platform)).map((a) => a.id)),
        }))?.id;
      } catch (e) {
        if (!(e instanceof PostError)) throw e;
        if (!e.id) throw new Refused(e.message);
        id = e.id; problem = e.message; // the post is in the Queue; sending it failed
      }
      await note(`Scheduled a post for ${g.name} at ${when(at, tz)}`, id);
      return { ...(id ? await after(id, tz) : {}), ...near, ...(problem ? { problem } : {}) };
    }
    case "book-folder": case "stop-folder": {
      const num = Number(b.plan), book = what === "book-folder";
      if (!Number.isSafeInteger(num) || num < 1) throw new Refused("Give the plan's number");
      const folders = await drive(book ? bookFolder(num) : stopFolder(num));
      await note(`Drive folder plan ${num}: ${book ? "booked" : "stopped"}`);
      return { folders };
    }
    case "log-credits": {
      const g = matchProfile(b.profile, await getProfiles()), credits = Number(b.credits), model = text(b.model, 60), hfJobId = text(b.generation, 80);
      if (!Number.isFinite(credits) || credits <= 0 || credits > 5000 || !model) throw new Refused("Give the credits and the model");
      if (!hfJobId) throw new Refused("Give Higgsfield's id of the generation, so it is counted once");
      if (await db.creditUse.findUnique({ where: { hfJobId } })) throw new Refused("That generation is already recorded");
      const url = text(b.url, 1000), seconds = Number(b.seconds);
      await db.creditUse.create({ data: { groupId: g.id, kind: b.kind === "image" ? "image" : "video", model, credits, seconds: seconds > 0 ? seconds : null, what: text(b.what, 200) || "ad", hfJobId, url: /^https:\/\//.test(url) ? url : null } });
      await note(`Recorded ${credits} credits for ${g.name}`);
      return { profile: g.name, credits };
    }
  }
}

/** The group's accounts that aren't in `keep`. */
const notThese = async (groupId: string, keep: string[]) =>
  (await db.groupAccount.findMany({ where: { groupId, accountId: { notIn: keep } }, select: { accountId: true } })).map((a) => a.accountId);

async function jobAfter(id: string, tz: string) {
  const [j, groups] = await Promise.all([findJob(cleanShortId(id)), db.group.findMany({ select: { id: true, name: true } })]);
  return { job: jobView(j, new Map(groups.map((g) => [g.id, g.name])), tz) };
}

export { ReelError };
