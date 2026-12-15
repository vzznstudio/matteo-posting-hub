import fs from "node:fs";
import { db } from "@/lib/db";
import { filePath } from "@/lib/storage";
import { makePreview } from "@/lib/video";

type Ctx = { params: Promise<{ file: string }> };

/**
 * Bytes start..end of a file as a web stream that reads only when asked. Readable.toWeb kept
 * pushing after a browser hung up (video seeks), throwing "Controller is already closed" uncaught.
 */
function fileStream(p: string, start: number, end: number): ReadableStream<Uint8Array> {
  let fh: fs.promises.FileHandle | null = null;
  let pos = start;
  const done = async () => { const h = fh; fh = null; await h?.close().catch(() => {}); };
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      fh ??= await fs.promises.open(p, "r");
      const n = Math.min(256 * 1024, end - pos + 1);
      const { bytesRead, buffer } = n > 0 ? await fh.read(Buffer.alloc(n), 0, n, pos) : { bytesRead: 0, buffer: Buffer.alloc(0) };
      if (!bytesRead) { await done(); c.close(); return; }
      pos += bytesRead;
      c.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead));
    },
    cancel: done,
  });
}

// Public, unguessable URL (/media/<cuid>.<ext>) so Postforme can fetch files. Range support for video scrubbing.
export async function GET(req: Request, { params }: Ctx) {
  const { file } = await params;
  const id = file.replace(/\.[a-z0-9]+$/i, "");
  // A reel with its sound baked in (baked-<uuid>.mp4) is served from its post, not the gallery.
  const baked = id.startsWith("baked-") ? await db.post.findFirst({ where: { bakedFile: file }, select: { bakedFile: true } }) : null;
  // TikTok's H.264 MP4 copy of a gallery video (<id>.h264.mp4), made by tiktokMediaUrl.
  const h264 = id.endsWith(".h264") ? await db.media.findUnique({ where: { id: id.slice(0, -5) }, select: { id: true } }) : null;
  // The panel's light preview copy (<id>.preview.mp4), made on first request and kept.
  const prev = id.endsWith(".preview") ? await db.media.findUnique({ where: { id: id.slice(0, -8) }, select: { id: true, fileName: true, mime: true } }) : null;
  if (prev) {
    if (!prev.mime.startsWith("video/")) return new Response("Not a video", { status: 404 });
    try {
      await makePreview(filePath(prev.fileName), filePath(`${prev.id}.preview.mp4`));
    } catch (e) {
      console.error("preview failed", prev.id, (e as Error).message.slice(0, 200));
      return Response.redirect(new URL(`/media/${prev.id}${prev.fileName.slice(prev.fileName.lastIndexOf("."))}`, req.url), 302); // the original still plays
    }
  }
  const m = prev
    ? { fileName: `${prev.id}.preview.mp4`, mime: "video/mp4" }
    : baked
    ? { fileName: baked.bakedFile!, mime: "video/mp4" }
    : h264
      ? { fileName: `${h264.id}.h264.mp4`, mime: "video/mp4" }
      : await db.media.findUnique({ where: { id } });
  if (!m) return new Response("Not found", { status: 404 });
  const p = filePath(m.fileName);
  if (!fs.existsSync(p)) return new Response("Gone", { status: 410 });
  const size = fs.statSync(p).size;
  const headers: Record<string, string> = {
    "Content-Type": m.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
  };
  const range = req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    return new Response(fileStream(p, start, end), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(fileStream(p, 0, size - 1), {
    headers: { ...headers, "Content-Length": String(size) },
  });
}
