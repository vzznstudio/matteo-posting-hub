import { db } from "./db";
import { bakeReel, pushPost } from "./publish";
import type { Track } from "./types";
import { CAROUSEL_MAX } from "./rules";

export type NewPost = {
  groupId: string; format: string; caption?: string; title?: string; music?: Track | null; mediaIds: string[];
  scheduledAt?: string | Date | null; mode?: "schedule" | "now" | "draft"; excludedAccountIds?: string[]; referenceId?: string | null; carouselId?: string | null;
  captionDueAt?: Date; // when Claude writes a missing caption; default: before everything else
};

export class PostError extends Error { constructor(msg: string, public id?: string) { super(msg); } }

/** Validate, store and send a post to every channel of its group. Used by Create and by the viral pipeline. */
export async function createPost(b: NewPost) {
  if (b.format !== "reel" && b.format !== "carousel") throw new PostError("Choose Reel or Carousel");
  const mediaIds: string[] = Array.isArray(b.mediaIds) ? b.mediaIds : [];
  if (!mediaIds.length) throw new PostError("Add at least one file");
  if (mediaIds.length > CAROUSEL_MAX) throw new PostError(`Up to ${CAROUSEL_MAX} files`);
  const files = await db.media.findMany({ where: { id: { in: mediaIds }, trashedAt: null }, select: { mime: true, fileName: true } });
  if (files.length !== mediaIds.length) throw new PostError("Some files are missing or in the bin");
  const videos = files.filter((f) => f.mime.startsWith("video/")).length;
  if (b.format === "reel" && (files.length !== 1 || videos !== 1)) throw new PostError("A reel needs exactly one video");
  if (b.format === "carousel" && files.length < 2) throw new PostError("A carousel needs at least 2 items");
  const group = await db.group.findUnique({ where: { id: String(b.groupId) }, include: { accounts: true } });
  if (!group || !group.accounts.length) throw new PostError("Pick a group with accounts in it");

  const excluded = new Set<string>(b.excludedAccountIds ?? []);
  const scheduledAt = b.scheduledAt ? new Date(b.scheduledAt) : null;
  if (b.mode === "schedule" && (!scheduledAt || Number.isNaN(scheduledAt.getTime()))) throw new PostError("Pick a date and time");

  // The reel's sound mixed into the video for TikTok/Facebook/YouTube (Instagram attaches it natively).
  let bakedFile: string | null = null;
  if (b.format === "reel" && b.music && group.blendSound) bakedFile = await bakeReel(files[0], b.music as Track);

  const post = await db.post.create({
    data: {
      groupId: group.id,
      format: b.format,
      caption: String(b.caption ?? "").slice(0, 5000),
      title: String(b.title ?? "").slice(0, 100),
      music: b.format === "reel" && b.music ? b.music : undefined,
      bakedFile,
      scheduledAt,
      referenceId: b.referenceId ?? null,
      carouselId: b.carouselId ?? null,
      enabled: b.mode !== "draft",
      media: { create: mediaIds.map((mediaId, position) => ({ mediaId, position })) },
      targets: { create: group.accounts.map((a) => ({ accountId: a.accountId, enabled: !excluded.has(a.accountId) })) },
    },
  });

  // No caption or title: Claude watches the video and writes them (a caption job, ahead of the long video jobs).
  if (b.mode !== "draft" && (!post.caption.trim() || !post.title.trim())) {
    await db.job.create({ data: { kind: "caption", postId: post.id, groupId: group.id, dueAt: b.captionDueAt ?? new Date(Date.now() - 86400_000), note: "Waiting to write a caption" } });
  }
  if (b.mode === "draft") return post;
  try {
    return await pushPost(post.id, b.mode === "now" ? "now" : "schedule");
  } catch (e) {
    throw new PostError((e as Error).message, post.id);
  }
}
