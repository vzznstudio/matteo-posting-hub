import { db, getSettings } from "./db";
import { postiz } from "./postiz";
import { postforme } from "./postforme";
import fs from "node:fs";
import path from "node:path";
import { filePath, publicMediaUrl } from "./storage";
import { bakeAudio, toMp4, videoCodec } from "./video";
import { randomUUID } from "node:crypto";
import { log } from "./log";
import { aggregateStatus, isSwitchedOff, musicApplies, supports, SWITCHED_OFF, type Format } from "./rules";
import type { Track } from "./types";
import { postedId } from "./ids";

type FullPost = NonNullable<Awaited<ReturnType<typeof loadPost>>>;
type Target = FullPost["targets"][number];

export function loadPost(id: string) {
  return db.post.findUnique({
    where: { id },
    include: {
      media: { include: { media: true }, orderBy: { position: "asc" } },
      targets: { include: { account: true } },
      group: { select: { tiktokDraft: true } },
    },
  });
}

// Postiz rejects non-MP4 video ("Unsupported file type."), so MOV/WEBM go up as a temporary MP4
// copy; the original stays for Postforme/TikTok, and postizPath caching means this runs once.
async function uploadToPostiz(media: { fileName: string; originalName: string; mime: string }) {
  if (!media.mime.startsWith("video/") || media.mime === "video/mp4") {
    return postiz.upload(media.fileName, media.originalName, media.mime);
  }
  const tmp = `${path.parse(media.fileName).name}.postiz.mp4`;
  try {
    await toMp4(filePath(media.fileName), filePath(tmp));
    return await postiz.upload(tmp, path.parse(media.originalName).name + ".mp4", "video/mp4");
  } finally {
    fs.rmSync(filePath(tmp), { force: true });
  }
}

/**
 * Mix the picked reel sound into the video, for the platforms that can't attach Instagram sounds
 * (TikTok, Facebook, YouTube). Returns the new file's name, or null when there's nothing to bake.
 * Done when the post is created: Instagram's preview links expire after about 1.5 days.
 */
export async function bakeReel(media: { fileName: string; mime: string }, music: Track | null | undefined) {
  if (!music?.previewUrl || music.bake === false || !media.mime.startsWith("video/")) return null;
  const res = await fetch(music.previewUrl).catch(() => null);
  if (!res?.ok) throw new Error("The sound's link has expired. Pick the sound again.");
  const id = randomUUID();
  const sound = filePath(`${id}.sound`);
  const out = `baked-${id}.mp4`;
  fs.writeFileSync(sound, Buffer.from(await res.arrayBuffer()));
  const pct = (v: unknown, d: number) => Math.min(100, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : d)) / 100;
  try {
    const t0 = Date.now();
    await bakeAudio(filePath(media.fileName), sound, filePath(out), { music: pct(music.audio_volume, 50), original: pct(music.video_volume, 100) });
    await log("info", "bake", `Mixed "${music.title}" (${music.artist}) into the video at music ${Math.round(pct(music.audio_volume, 50) * 100)}%, original ${Math.round(pct(music.video_volume, 100) * 100)}% in ${((Date.now() - t0) / 1000).toFixed(1)}s (${out})`);
  } catch (e) {
    fs.rmSync(filePath(out), { force: true });
    await log("error", "bake", `Couldn't mix "${music.title}" into the video: ${(e as Error).message.slice(0, 300)}`);
    throw new Error(`Couldn't add the sound to the video: ${(e as Error).message.slice(0, 200)}`);
  } finally {
    fs.rmSync(sound, { force: true });
  }
  return out;
}

/** The file a platform gets: the baked copy for TikTok/Facebook/YouTube when there is one. */
const bakedFor = (post: FullPost, platform: string) => (post.bakedFile && platform !== "instagram" ? post.bakedFile : null);

async function postizMedia(post: FullPost) {
  const out: { id: string; path: string }[] = [];
  for (const { media } of post.media) {
    if (!media.postizPath) {
      const up = await uploadToPostiz(media);
      await db.media.update({ where: { id: media.id }, data: { postizId: up.id, postizPath: up.path } });
      media.postizId = up.id;
      media.postizPath = up.path;
    }
    out.push({ id: media.postizId ?? media.id, path: media.postizPath! });
  }
  return out;
}

function postizSettings(post: FullPost, platform: string, privacy: string) {
  if (platform === "instagram") {
    const s: Record<string, unknown> = { __type: "instagram", post_type: "post", collaborators: [] };
    if (post.music && musicApplies(platform, post.format as Format)) {
      const m = post.music as unknown as Track;
      const pct = (v: unknown, d: number) => Math.round(Math.min(100, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : d)));
      s.audio = { id: m.id, title: m.title, artist: m.artist, image: m.image, audio_volume: pct(m.audio_volume, 50), video_volume: pct(m.video_volume, 100) };
    }
    return s;
  }
  if (platform === "facebook") return { __type: "facebook", post_type: "post" };
  if (platform === "youtube") {
    const title = (post.title || post.caption.split("\n")[0] || "New video").slice(0, 100).padEnd(2, ".");
    return { __type: "youtube", title, type: privacy, selfDeclaredMadeForKids: "no", tags: [] };
  }
  return {};
}

/**
 * TikTok gets videos as H.264 MP4 only: HEVC .mov files posted through the API came out muted,
 * while the same clips as H.264 MP4 kept their sound. The copy is made once, next to the original
 * (<id>.h264.mp4, served at /media/<id>.h264.mp4). Every video gets the copy so its audio meets
 * TikTok's spec (AAC stereo 48 kHz 192k); H.264 video is copied, so it takes seconds.
 */
export async function tiktokMediaUrl(media: { id: string; fileName: string; mime: string; originalName?: string }, postId?: string) {
  if (!media.mime.startsWith("video/")) return publicMediaUrl(media.id, media.fileName);
  const copy = `${media.id}.h264.mp4`;
  const name = media.originalName ?? media.fileName;
  if (fs.existsSync(filePath(copy))) {
    await log("info", "convert", `${name}: reusing the H.264 MP4 copy made earlier (${copy})`, postId);
  } else {
    const codec = await videoCodec(filePath(media.fileName));
    const t0 = Date.now();
    await toMp4(filePath(media.fileName), filePath(copy));
    const after = await videoCodec(filePath(copy));
    await log("info", "convert", `${name}: converted ${codec ?? "?"} ${media.mime} to ${after} MP4 in ${((Date.now() - t0) / 1000).toFixed(1)}s (${copy})`, postId);
  }
  return publicMediaUrl(`${media.id}.h264`, copy);
}

/** TikTok (Postforme) refuses an empty caption ("caption is required"): fall back to the title, plus common tags. */
export function captionOrFallback(caption: string, title?: string | null) {
  if (caption.trim()) return caption;
  return [title?.trim(), "#fyp #foryou #trending"].filter(Boolean).join("\n\n");
}

async function pfmBody(post: FullPost, accountExternalId: string, privacy: string, when: Date | null) {
  const baked = bakedFor(post, "tiktok");
  return {
    caption: captionOrFallback(post.caption, post.title),
    social_accounts: [accountExternalId],
    media: baked
      ? [{ url: publicMediaUrl(path.parse(baked).name, baked) }]
      : await Promise.all(post.media.map(async ({ media }) => ({ url: await tiktokMediaUrl(media, post.id) }))),
    scheduled_at: when ? when.toISOString() : null,
    platform_configurations: {
      // Draft: lands in the TikTok app's drafts to publish there (the group setting; API-published posts got muted on some accounts).
      tiktok: { privacy_status: privacy, is_draft: !!post.group?.tiktokDraft, ...(post.title ? { title: post.title.slice(0, 90) } : {}),
        // Daily carousels: AI-made pictures, so labelled as such; a photo post without a sound gets one from TikTok.
        ...(post.carouselId ? { is_ai_generated: true, auto_add_music: true, allow_comment: true } : {}) },
    },
  };
}

async function removeRemote(t: Target) {
  if (!t.remoteId) return;
  try {
    if (t.account.provider === "postiz") await postiz.deletePost(t.remoteId);
    else await postforme.deletePost(t.remoteId);
  } catch (e) {
    // Already gone upstream is fine, and so is a Postforme post it already processed (failed or published):
    // it can't be deleted and won't run again, so a retry just creates a new one. Anything else surfaces on the target.
    if (!/ 404|Can only delete scheduled or draft posts/.test((e as Error).message)) throw e;
  }
}

/**
 * Push a post to every enabled target. "schedule" uses post.scheduledAt; "now" publishes immediately.
 * Existing remote copies are replaced, which is how schedule edits reach every platform.
 */
export async function pushPost(postId: string, mode: "schedule" | "now" = "schedule", only?: { failed?: true; accountId?: string; platform?: string }) {
  const post = await loadPost(postId);
  if (!post) throw new Error("Post not found");
  const settings = await getSettings();
  const when = mode === "now" ? null : post.scheduledAt;
  if (mode === "schedule" && (!when || when.getTime() < Date.now() - 60_000)) throw new Error("Pick a time in the future");
  const mimes = post.media.map((m) => m.media.mime);
  let cachedPostizMedia: { id: string; path: string }[] | null = null;
  let cachedBaked: { id: string; path: string }[] | null = null;
  const timing = mode === "now" ? "now" : `for ${when?.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  if (only?.failed) await log("info", "queue", `Retrying failed channels${only.accountId ? " (one channel)" : ""}, ${timing}`, postId);

  for (const t of post.targets) {
    const who = `${t.account.platform} @${t.account.handle ?? t.account.name}`;
    if (t.status === "published") continue;
    // Retry touches failed targets only, so a platform that already took the post isn't posted twice.
    // Asked for by name, it also sends a target skipped while its account was off.
    const retryable = t.status === "failed" || (!!only?.accountId && isSwitchedOff(t));
    if (only && ((only.failed && !retryable) || (only.accountId && t.accountId !== only.accountId) || (only.platform && t.account.platform !== only.platform))) continue;
    const fit = !t.account.active && t.enabled ? ({ ok: false, reason: SWITCHED_OFF } as const) : supports(t.account.platform, post.format as Format, mimes);
    if (!t.enabled || !fit.ok) {
      await removeRemote(t).catch(() => {});
      await db.postTarget.update({
        where: { id: t.id },
        data: { remoteId: null, status: fit.ok ? "pending" : "skipped", error: fit.ok ? null : fit.reason },
      });
      if (!fit.ok) await log("warn", t.account.platform, `${who}: skipped, ${fit.reason}`, postId);
      continue;
    }
    try {
      if (t.account.provider === "postiz") {
        await removeRemote(t);
        const baked = bakedFor(post, t.account.platform);
        let image: { id: string; path: string }[];
        if (baked) image = cachedBaked ??= [await postiz.upload(baked, "reel.mp4", "video/mp4")];
        else image = cachedPostizMedia ??= await postizMedia(post);
        const res = await postiz.createPost({
          type: mode === "now" ? "now" : "schedule",
          date: (when ?? new Date()).toISOString(),
          shortLink: false,
          tags: [],
          posts: [
            {
              integration: { id: t.account.externalId },
              value: [{ content: post.caption, image }],
              settings: postizSettings(post, t.account.platform, settings.youtubePrivacy),
            },
          ],
        });
        await db.postTarget.update({
          where: { id: t.id },
          data: { remoteId: res[0]?.postId ?? null, status: "scheduled", error: null },
        });
        const audio = t.account.platform === "instagram" && (postizSettings(post, "instagram", "") as { audio?: unknown }).audio ? ", Instagram sound attached" : "";
        await log("info", t.account.platform, `${who}: sent to Postiz ${timing}, file ${baked ? `${baked} (sound baked in)` : post.media.map((m) => m.media.originalName).join(", ")}${audio}`, postId);
      } else {
        const body = await pfmBody(post, t.account.externalId, settings.tiktokPrivacy, when);
        let res: { id: string };
        if (t.remoteId && mode === "schedule") {
          try {
            res = await postforme.updatePost(t.remoteId, body);
          } catch {
            await removeRemote(t);
            res = await postforme.createPost(body);
          }
        } else {
          await removeRemote(t);
          res = await postforme.createPost(body);
        }
        await db.postTarget.update({ where: { id: t.id }, data: { remoteId: res.id, status: "scheduled", error: null } });
        await log("info", t.account.platform, `${who}: sent to Postforme ${timing}${post.group?.tiktokDraft ? " as a draft (publish it in the TikTok app)" : ""}, file ${body.media.map((m) => m.url.split("/").pop()).join(", ")}`, postId);
      }
    } catch (e) {
      await db.postTarget.update({
        where: { id: t.id },
        data: { status: "failed", error: (e as Error).message.slice(0, 500) },
      });
      await log("error", t.account.platform, `${who}: send failed: ${(e as Error).message}`, postId);
    }
  }
  // A retry keeps the post's original time: the targets that went out did so then.
  return refreshAggregate(postId, mode === "now" && !only ? new Date() : undefined);
}

/** Re-send a group's upcoming TikTok posts, e.g. after its draft setting changed. Other platforms are left alone. */
export async function resendGroupTikTok(groupId: string) {
  const posts = await db.post.findMany({
    where: { groupId, enabled: true, scheduledAt: { gt: new Date(Date.now() + 2 * 60_000) }, targets: { some: { status: "scheduled", account: { platform: "tiktok" } } } },
    select: { id: true },
  });
  for (const p of posts) await pushPost(p.id, "schedule", { platform: "tiktok" });
  return posts.length;
}

/**
 * The on/off switch of an account in Setup. Off: its upcoming posts are pulled from the platform, and channels that
 * already failed count as skipped, so those posts no longer read "Partly published" and "Retry all failed" leaves them
 * alone. The posts and videos stay. On: upcoming posts are sent to it again; past ones wait for "Send now" in the Queue.
 */
export async function setAccountActive(accountId: string, active: boolean) {
  const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
  if (account.offPanel && active) throw new Error(`${account.name} is handled by another system, so it stays off here`);
  if (account.active === active) return { upcoming: 0, skipped: 0, errors: [] as string[] };
  // First, so a post created meanwhile already follows the switch.
  await db.account.update({ where: { id: accountId }, data: { active } });
  const who = `@${(account.handle ?? account.name).replace(/^@/, "")}`;
  const soon = new Date(Date.now() + 2 * 60_000);
  const errors: string[] = [];
  let upcoming = 0;
  let skipped = 0;

  if (active) {
    const waiting = await db.postTarget.findMany({
      where: { accountId, enabled: true, status: "skipped", error: { startsWith: SWITCHED_OFF }, post: { enabled: true, scheduledAt: { gt: soon } } },
      select: { postId: true },
    });
    for (const { postId } of waiting) {
      await pushPost(postId, "schedule", { accountId });
      const sent = await db.postTarget.findUnique({ where: { postId_accountId: { postId, accountId } }, select: { status: true, error: true } });
      if (sent?.status === "scheduled") upcoming++;
      else errors.push(sent?.error ?? "Couldn't send a post");
    }
  } else {
    const targets = await db.postTarget.findMany({
      where: { accountId, enabled: true, OR: [{ status: "failed" }, { status: "scheduled", post: { scheduledAt: { gt: soon } } }] },
      include: { account: true, post: { select: { enabled: true } } },
    });
    for (const t of targets as (Target & { post: { enabled: boolean } })[]) {
      const wasScheduled = t.status === "scheduled";
      try {
        if (wasScheduled) await removeRemote(t);
      } catch (e) {
        errors.push((e as Error).message); // still on the platform's schedule, so it stays "Scheduled" here
        continue;
      }
      await db.postTarget.update({
        where: { id: t.id },
        data: { status: "skipped", remoteId: null, error: wasScheduled || !t.error ? SWITCHED_OFF : `${SWITCHED_OFF}. It had failed: ${t.error}`.slice(0, 500) },
      });
      if (wasScheduled) upcoming++;
      else skipped++;
      await refreshAggregate(t.postId);
    }
  }
  await log(errors.length ? "warn" : "info", account.platform, active
    ? `${who}: switched on in Setup; ${upcoming} upcoming post${upcoming === 1 ? "" : "s"} sent to it again${errors.length ? `, ${errors.length} failed: ${errors[0]}` : ""}`
    : `${who}: switched off in Setup; ${upcoming} upcoming post${upcoming === 1 ? "" : "s"} pulled, ${skipped} failed channel${skipped === 1 ? "" : "s"} marked skipped${errors.length ? `, ${errors.length} couldn't be pulled: ${errors[0]}` : ""}`);
  return { upcoming, skipped, errors };
}

/** Re-push only the failed targets (or one of them): still scheduled if the time is ahead, otherwise now. */
export async function retryFailed(postId: string, accountId?: string) {
  const post = await db.post.findUnique({ where: { id: postId } });
  if (!post) throw new Error("Post not found");
  const ahead = !!post.scheduledAt && post.scheduledAt.getTime() > Date.now() + 60_000;
  return pushPost(postId, ahead ? "schedule" : "now", { failed: true, accountId });
}

/** Pull a post off every platform but keep it locally (queue toggle off). */
export async function unschedulePost(postId: string) {
  const post = await loadPost(postId);
  if (!post) return;
  for (const t of post.targets) {
    if (t.status === "published") continue;
    await removeRemote(t);
    await db.postTarget.update({ where: { id: t.id }, data: { remoteId: null, status: "pending", error: null } });
  }
  await db.post.update({ where: { id: postId }, data: { enabled: false, status: "draft" } });
}

export async function deletePost(postId: string) {
  const post = await loadPost(postId);
  if (!post) return;
  for (const t of post.targets) if (t.status !== "published") await removeRemote(t).catch(() => {});
  await db.post.delete({ where: { id: postId } });
  if (post.bakedFile) fs.rmSync(filePath(post.bakedFile), { force: true });
}

/** Remove a post from the hub only: nothing is deleted on any platform, Postiz or Postforme. Media stays in the gallery. */
export async function forgetPost(postId: string) {
  const post = await db.post.findUnique({ where: { id: postId }, select: { bakedFile: true } });
  if (!post) return;
  await db.post.delete({ where: { id: postId } });
  if (post.bakedFile) fs.rmSync(filePath(post.bakedFile), { force: true });
  await log("info", "queue", "Removed from the hub only (left on the platforms)", postId);
}

async function refreshAggregate(postId: string, publishedAt?: Date) {
  const post = await loadPost(postId);
  if (!post) return null;
  const status = aggregateStatus(post.targets, post.enabled);
  return db.post.update({
    where: { id: postId },
    data: { status, ...(publishedAt ? { scheduledAt: publishedAt } : {}) },
  });
}

/** Marks a target published and gives it its posted ID (nth post on that account). On Instagram its story is queued with it. Returns the ID. */
async function markPublished(t: { id: string; accountId: string; account: { handle: string | null; name: string; platform: string }; post: { scheduledAt: Date | null; referenceId: string | null } }, url: string | null) {
  const at = t.post.scheduledAt ?? new Date();
  const [n, ref, s] = await Promise.all([
    db.postTarget.count({ where: { accountId: t.accountId, postedId: { not: null } } }),
    t.post.referenceId ? db.reference.findUnique({ where: { id: t.post.referenceId }, select: { num: true } }) : null,
    db.settings.findUnique({ where: { id: 1 }, select: { timezone: true, stories: true } }),
  ]);
  const pid = postedId(t.account, n + 1, ref?.num ?? null, at, s?.timezone || "Europe/Rome");
  await db.postTarget.update({ where: { id: t.id }, data: {
    status: "published", url, postedId: pid, postedAt: at,
    ...(t.account.platform === "instagram" && s?.stories ? { story: { connectOrCreate: { where: { targetId: t.id }, create: {} } } } : {}),
  } });
  return pid;
}

/** Ask both providers what happened to targets whose time has passed. */
export async function syncStatuses() {
  const due = await db.postTarget.findMany({
    where: {
      status: "scheduled",
      remoteId: { not: null },
      post: { scheduledAt: { lte: new Date(Date.now() + 5 * 60_000) } },
    },
    include: { account: true, post: true },
    take: 50,
  });
  const touched = new Set<string>();
  for (const t of due) {
    try {
      if (t.account.provider === "postiz") {
        const at = t.post.scheduledAt ?? new Date();
        // Up to now: a retry days later goes out at the retry's time, not the post's.
        const { posts } = await postiz.listPosts(new Date(at.getTime() - 864e5), new Date(Date.now() + 864e5));
        const p = posts.find((x) => x.id === t.remoteId);
        if (!p) continue;
        if (p.state === "PUBLISHED") {
          const pid = await markPublished(t, p.releaseURL ?? null);
          await log("info", t.account.platform, `@${t.account.handle ?? t.account.name}: published as ${pid}${p.releaseURL ? ` ${p.releaseURL}` : ""}`, t.postId);
        } else if (p.state === "ERROR") {
          await db.postTarget.update({
            where: { id: t.id },
            data: { status: "failed", error: p.error || "The platform rejected the post" },
          });
          await log("error", t.account.platform, `@${t.account.handle ?? t.account.name}: failed on the platform: ${p.error || "rejected"}`, t.postId);
        } else continue;
      } else {
        const { data } = await postforme.results(t.remoteId!);
        if (!data.length) continue;
        const r = data[0];
        const pid = r.success
          ? await markPublished(t, r.platform_data?.url ?? null)
          : (await db.postTarget.update({ where: { id: t.id }, data: { status: "failed", error: JSON.stringify(r.error).slice(0, 500) } }), null);
        await log(r.success ? "info" : "error", t.account.platform, r.success
          ? `@${t.account.handle ?? t.account.name}: published as ${pid}${r.platform_data?.url ? ` ${r.platform_data.url}` : ""}`
          : `@${t.account.handle ?? t.account.name}: failed on the platform: ${JSON.stringify(r.error).slice(0, 300)}`, t.postId);
      }
      touched.add(t.postId);
    } catch {
      // Provider hiccup: retried on the next sync.
    }
  }
  for (const id of touched) await refreshAggregate(id);
  return touched.size;
}
