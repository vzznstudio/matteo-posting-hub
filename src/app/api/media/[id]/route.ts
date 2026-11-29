import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { purgeMedia } from "@/lib/cleanup";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { filePath } from "@/lib/storage";
import { cleanSegments, editVideo, probe } from "@/lib/video";
import { toMedia } from "@/lib/queries";

type Ctx = { params: Promise<{ id: string }> };

// { action: "trash" | "restore" }
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { action } = await req.json();
  await db.media.update({ where: { id }, data: { trashedAt: action === "trash" ? new Date() : null } });
  return NextResponse.json({ ok: true });
}

// Permanent delete, only from the bin.
export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  const m = await db.media.findUnique({ where: { id } });
  if (!m) return NextResponse.json({ ok: true });
  if (!m.trashedAt) return NextResponse.json({ error: "Move it to the bin first" }, { status: 400 });
  const pending = await db.postMedia.count({
    where: { mediaId: id, post: { status: { in: ["scheduled", "partial"] } } },
  });
  if (pending) return NextResponse.json({ error: "A scheduled post still uses this file" }, { status: 409 });
  await purgeMedia(m.id, m.fileName);
  return NextResponse.json({ ok: true });
}

// Trim / change original sound of a video. Writes a NEW media item (the old one may already be
// cached at Postiz), so posts using the original are untouched.
// Body: { segments: [{start,end} | {gap: seconds}] in play order (or legacy start/end), volume (0-200 %) }
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const m = await db.media.findUnique({ where: { id } });
  if (!m || !m.mime.startsWith("video/")) return NextResponse.json({ error: "Video not found" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const src = filePath(m.fileName);
  const info = await probe(src).catch(() => null);
  if (!info?.duration) return NextResponse.json({ error: "Could not read this video" }, { status: 422 });
  const segments = cleanSegments(b.segments ?? [{ start: b.start ?? 0, end: b.end ?? info.duration }], info.duration);
  const gain = Math.min(2, Math.max(0, (Number.isFinite(Number(b.volume)) ? Number(b.volume) : 100) / 100));
  if (!segments.length || !segments.some((x) => "start" in x) || segments.reduce((t, x) => t + ("gap" in x ? x.gap : x.end - x.start), 0) < 1) {
    return NextResponse.json({ error: "Keep at least 1 second" }, { status: 400 });
  }

  const fileName = randomUUID() + ".mp4";
  const dest = filePath(fileName);
  try {
    await editVideo(src, dest, { segments, gain, hasAudio: info.hasAudio, w: info.width ?? 1080, h: info.height ?? 1920, fps: info.fps });
  } catch (e) {
    fs.rmSync(dest, { force: true });
    return NextResponse.json({ error: `Editing failed: ${(e as Error).message.split("\n")[0].slice(0, 200)}` }, { status: 500 });
  }
  const out = await probe(dest);
  const base = m.originalName.replace(/\.[^.]+$/, "");
  const media = await db.media.create({
    data: {
      fileName, originalName: `${base} (edited).mp4`, mime: "video/mp4", size: BigInt(fs.statSync(dest).size),
      width: out.width, height: out.height, duration: out.duration,
    },
  });
  return NextResponse.json(toMedia(media));
}
