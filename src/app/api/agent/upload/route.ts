import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";
import { ensureUploadDir, filePath, publicMediaUrl } from "@/lib/storage";
import { makePreview, probe } from "@/lib/video";

const ALLOWED = /^(image\/(jpeg|png|webp)|video\/(mp4|quicktime|webm))$/;

// One file from the runner, streamed. Query: name, type, source=upload|reference|carousel.
// "reference" files are source clips for the Research page and stay out of the Gallery, and so do the slides of the daily carousels.
export async function PUT(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const q = new URL(req.url).searchParams;
  const mime = q.get("type") || "";
  if (!ALLOWED.test(mime)) return NextResponse.json({ error: "Only JPG, PNG, WEBP, MP4, MOV, WEBM" }, { status: 415 });
  if (!req.body) return NextResponse.json({ error: "Empty file" }, { status: 400 });
  const originalName = (q.get("name") || "file").slice(0, 200);
  const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, "") || "." + mime.split("/")[1];
  await ensureUploadDir();
  const fileName = randomUUID() + ext;
  const dest = filePath(fileName);
  try {
    await pipeline(Readable.fromWeb(req.body as never), fs.createWriteStream(dest));
  } catch {
    fs.rmSync(dest, { force: true });
    return NextResponse.json({ error: "Upload interrupted" }, { status: 400 });
  }
  const size = fs.statSync(dest).size;
  if (!size) { fs.rmSync(dest, { force: true }); return NextResponse.json({ error: "Empty file" }, { status: 400 }); }
  const p = mime.startsWith("video/") ? await probe(dest).catch(() => null) : null;
  const media = await db.media.create({
    data: {
      fileName, originalName, mime, size: BigInt(size), source: ["reference", "carousel"].includes(q.get("source") ?? "") ? q.get("source")! : "upload",
      width: p?.width ?? null, height: p?.height ?? null, duration: p?.duration ?? null,
    },
  });
  if (mime.startsWith("video/")) void makePreview(filePath(fileName), filePath(`${media.id}.preview.mp4`)).catch(() => {});
  return NextResponse.json({ id: media.id, url: publicMediaUrl(media.id, fileName), duration: media.duration });
}
