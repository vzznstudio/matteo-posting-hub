import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { ensureUploadDir, filePath } from "@/lib/storage";
import { makePreview, probe } from "@/lib/video";

const ALLOWED = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime|webm))$/;

// Excluded from middleware: Next clones middleware request bodies and cuts them at 10MB,
// which silently truncated videos. So the session is checked here instead.
// Chunked: the browser sends the file in pieces, because Traefik drops any request still
// being read after 60 s, which capped file size on slow connections.
// Query: upload (client uuid), offset, last=1 on the final piece; name, type, w, h, d
// (dimensions/duration measured in the browser) on the final piece.
// Each piece is streamed to <upload>.part, truncated to `offset` first so a retried piece
// overwrites a half-written one instead of duplicating bytes.
export async function PUT(req: Request) {
  if (!(await verifySession((await cookies()).get(SESSION_COOKIE)?.value))) {
    return NextResponse.json({ error: "Signed out" }, { status: 401 });
  }
  const q = new URL(req.url).searchParams;
  const mime = q.get("type") || "";
  const originalName = (q.get("name") || "upload").slice(0, 200);
  if (!ALLOWED.test(mime)) {
    return NextResponse.json({ error: "Only images (JPG, PNG, WEBP, GIF) and videos (MP4, MOV, WEBM)" }, { status: 415 });
  }
  const upload = q.get("upload") || "";
  const offset = Number(q.get("offset") || 0);
  if (!/^[0-9a-f-]{36}$/.test(upload) || !Number.isSafeInteger(offset) || offset < 0) {
    return NextResponse.json({ error: "Bad upload request" }, { status: 400 });
  }
  if (!req.body) return NextResponse.json({ error: "Empty file" }, { status: 400 });

  await ensureUploadDir();
  const part = filePath(`${upload}.part`);
  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  if (have < offset) return NextResponse.json({ error: "Missing an earlier piece", size: have }, { status: 409 });
  if (have > offset) fs.truncateSync(part, offset);
  try {
    await pipeline(Readable.fromWeb(req.body as never), fs.createWriteStream(part, { flags: "a" }));
  } catch {
    return NextResponse.json({ error: "Upload interrupted, try again" }, { status: 400 });
  }
  if (q.get("last") !== "1") return NextResponse.json({ size: fs.statSync(part).size });

  const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, "") || "." + mime.split("/")[1];
  const fileName = randomUUID() + ext;
  const dest = filePath(fileName);
  fs.renameSync(part, dest);
  const size = fs.statSync(dest).size;
  if (!size) {
    fs.rmSync(dest, { force: true });
    return NextResponse.json({ error: "Empty file" }, { status: 400 });
  }
  const num = (k: string) => {
    const v = Number(q.get(k));
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  let w = num("w"), h = num("h"), d = num("d");
  // Videos: trust ffprobe over the browser (it can miss duration, e.g. some MOV files on iPad).
  if (mime.startsWith("video/")) {
    const p = await probe(dest).catch(() => null);
    if (p?.duration) { d = p.duration; w = p.width ?? w; h = p.height ?? h; }
  }
  const source = q.get("source") === "sheet" && mime.startsWith("image/") ? "sheet" : "upload"; // sheets stay out of the gallery
  const media = await db.media.create({
    data: {
      source, fileName, originalName, mime, size: BigInt(size),
      width: w ? Math.round(w) : null, height: h ? Math.round(h) : null, duration: d,
    },
  });
  // The panel's light preview copy, made in the background so the first play is already fast.
  if (mime.startsWith("video/")) void makePreview(dest, filePath(`${media.id}.preview.mp4`)).catch(() => {});
  return NextResponse.json({ ...media, size });
}
