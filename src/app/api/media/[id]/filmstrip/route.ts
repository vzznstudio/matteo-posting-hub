import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { filePath, UPLOAD_DIR } from "@/lib/storage";
import { filmstrip, probe } from "@/lib/video";

// Timeline thumbnails for the video editor: one 12-frame JPEG strip, made once and cached on disk.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = await db.media.findUnique({ where: { id } });
  if (!m || !m.mime.startsWith("video/")) return new Response("Not found", { status: 404 });
  const dir = path.join(UPLOAD_DIR, "strips");
  const out = path.join(dir, `${m.id}.jpg`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(dir, { recursive: true });
    const src = filePath(m.fileName);
    const duration = m.duration ?? (await probe(src)).duration ?? 1;
    try {
      await filmstrip(src, out, duration);
    } catch {
      fs.rmSync(out, { force: true });
      return new Response("Could not make thumbnails", { status: 500 });
    }
  }
  return new Response(fs.readFileSync(out), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } });
}
