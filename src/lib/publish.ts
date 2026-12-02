import { db, getSettings } from "./db";
import { postiz } from "./postiz";
import { postforme } from "./postforme";
import fs from "node:fs";
import path from "node:path";
import { filePath, publicMediaUrl } from "./storage";
import { bakeAudio, toMp4, videoCodec } from "./video";
import { randomUUID } from "node:crypto";
import { aggregateStatus, musicApplies, supports, type Format } from "./rules";
import type { Track } from "./types";

type FullPost = NonNullable<Awaited<ReturnType<typeof loadPost>>>;
type Target = FullPost["targets"][number];

export function loadPost(id: string) {
  return db.post.findUnique({
    where: { id },
    include: {
      media: { include: { media: true }, orderBy: { position: "asc" } },
      targets: { include: { account: true } },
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
    await bakeAudio(filePath(media.fileName), sound, filePath(out), { music: pct(music.audio_volume, 50), original: pct(music.video_volume, 100) });
  } catch (e) {
    fs.rmSync(filePath(out), { force: true });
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
 * (<id>.h264.mp4, served at /media/<id>.h264.mp4); videos already in H.264 MP4 go as they are.
 */
export async function tiktokMediaUrl(media: { id: string; fileName: string; mime: string }) {
  if (!media.mime.startsWith("video/")) return publicMediaUrl(media.id, media.fileName);
  const copy = `${media.id}.h264.mp4`;
  if (!fs.existsSync(filePath(copy))) {
    if (media.mime === "video/mp4" && (await videoCodec(filePath(media.fileName))) === "h264") return publicMediaUrl(media.id, media.fileName);
    await toMp4(filePath(media.fileName), filePath(copy));
  }
  return publicMediaUrl(`${media.id}.h264`, copy);
}

async function pfmBody(post: FullPost, accountExternalId: string, privacy: string, when: Date | null) {
  const baked = bakedFor(post, "tiktok");
  return {
    caption: post.caption,
    social_accounts: [accountExternalId],
    media: baked
      ? [{ url: publicMediaUrl(path.parse(baked).name, baked) }]
      : await Promise.all(post.media.map(async ({ media }) => ({ url: await tiktokMediaUrl(media) }))),
    scheduled_at: when ? when.toISOString() : null,
    platform_configurations: {
      tiktok: { privacy_status: privacy, is_draft: false, ...(post.title ? { title: post.title.slice(0, 90) } : {}) },
    },
  };
}

async function removeRemote(t: Target) {
  if (!t.remoteId) return;
  try {
    if (t.account.provider === "postiz") await postiz.deletePost(t.remoteId);
    else await postforme.deletePost(t.remoteId);
  } catch (e) {
    // Already gone upstream is fine; anything else surfaces on the target.
    if (!/ 404/.test((e as Error).message)) throw e;
  }
}

/**
 * Push a post to every enabled target. "schedule" uses post.scheduledAt; "now" publishes immediately.
 * Existing remote copies are replaced, which is how schedule edits reach every platform.
 */
export async function pushPost(postId: string, mode: "schedule" | "now" = "schedule", only?: { failed: true; accountId?: string }) {
  const post = await loadPost(postId);
  if (!post) throw new Error("Post not found");
  const settings = await getSettings();
  const when = mode === "now" ? null : post.scheduledAt;
  if (mode === "schedule" && (!when || when.getTime() < Date.now() - 60_000)) throw new Error("Pick a time in the future");
  const mimes = post.media.map((m) => m.media.mime);
  let cachedPostizMedia: { id: string; path: string }[] | null = null;
  let cachedBaked: { id: string; path: string }[] | null = null;

  for (const t of post.targets) {
    if (t.status === "published") continue;
    // Retry touches failed targets only, so a platform that already took the post isn't posted twice.
    if (only && (t.status !== "failed" || (only.accountId && t.accountId !== only.accountId))) continue;
    const fit = supports(t.account.platform, post.format as Format, mimes);
    if (!t.enabled || !fit.ok) {
      await removeRemote(t).catch(() => {});
      await db.postTarget.update({
        where: { id: t.id },
        data: { remoteId: null, status: fit.ok ? "pending" : "skipped", error: fit.ok ? null : fit.reason },
      });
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
      }
    } catch (e) {
      await db.postTarget.update({
        where: { id: t.id },
        data: { status: "failed", error: (e as Error).message.slice(0, 500) },
      });
    }
  }
  // A retry keeps the post's original time: the targets that went out did so then.
  return refreshAggregate(postId, mode === "now" && !only ? new Date() : undefined);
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
        const { posts } = await postiz.listPosts(new Date(at.getTime() - 864e5), new Date(at.getTime() + 864e5));
        const p = posts.find((x) => x.id === t.remoteId);
        if (!p) continue;
        if (p.state === "PUBLISHED") {
          await db.postTarget.update({ where: { id: t.id }, data: { status: "published", url: p.releaseURL } });
        } else if (p.state === "ERROR") {
          await db.postTarget.update({
            where: { id: t.id },
            data: { status: "failed", error: p.error || "The platform rejected the post" },
          });
        } else continue;
      } else {
        const { data } = await postforme.results(t.remoteId!);
        if (!data.length) continue;
        const r = data[0];
        await db.postTarget.update({
          where: { id: t.id },
          data: r.success
            ? { status: "published", url: r.platform_data?.url ?? null }
            : { status: "failed", error: JSON.stringify(r.error).slice(0, 500) },
        });
      }
      touched.add(t.postId);
    } catch {
      // Provider hiccup: retried on the next sync.
    }
  }
  for (const id of touched) await refreshAggregate(id);
  return touched.size;
}
