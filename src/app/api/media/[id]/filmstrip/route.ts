import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { filePath, UPLOAD_DIR } from "@/lib/storage";
import { filmstrip, posterFrame, probe } from "@/lib/video";

// Timeline thumbnails for the video editor: one 12-frame JPEG strip, made once and cached on disk.
// ?poster=1 gives a single frame instead (iPad Safari leaves <video preload=metadata> tiles blank).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = await db.media.findUnique({ where: { id } });
  if (!m || !m.mime.startsWith("video/")) return new Response("Not found", { status: 404 });
  const dir = path.join(UPLOAD_DIR, "strips");
  const poster = new URL(req.url).searchParams.has("poster");
  const out = path.join(dir, poster ? `${m.id}-poster.jpg` : `${m.id}.jpg`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(dir, { recursive: true });
    const src = filePath(m.fileName);
    const duration = m.duration ?? (await probe(src)).duration ?? 1;
    try {
      if (poster) await posterFrame(src, out);
      else await filmstrip(src, out, duration);
    } catch (e) {
      fs.rmSync(out, { force: true });
      // The ffmpeg message makes a broken server setup (e.g. ffmpeg missing) visible in the network tab.
      const why = (e as Error).message.split("\n").slice(0, 2).join(" ").slice(0, 300);
      console.error("thumbnail failed", m.id, why);
      return new Response(`Could not make thumbnails: ${why}`, { status: 500 });
    }
  }
  return new Response(fs.readFileSync(out), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } });
}
