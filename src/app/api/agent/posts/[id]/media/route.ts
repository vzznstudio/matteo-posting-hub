import fs from "node:fs";
import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { pushPost, unschedulePost } from "@/lib/publish";
import { filePath } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

// Replace the video of a scheduled post (e.g. a re-burned version): it is taken off the platforms, gets the new file
// and is scheduled again at the same time with the same caption. Body: { mediaId }. Published posts are refused.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { id } = await params;
  const { mediaId } = await req.json();
  const post = await db.post.findUnique({ where: { id }, include: { targets: true } });
  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
  if (post.targets.some((t) => t.status === "published")) return NextResponse.json({ error: "Already published on a platform" }, { status: 400 });
  if (!post.scheduledAt || post.scheduledAt.getTime() < Date.now() + 60_000) return NextResponse.json({ error: "Its time has passed" }, { status: 400 });
  if (!(await db.media.findUnique({ where: { id: String(mediaId) } }))) return NextResponse.json({ error: "No such upload" }, { status: 400 });
  try {
    await unschedulePost(id);
    await db.postMedia.deleteMany({ where: { postId: id } });
    await db.postMedia.create({ data: { postId: id, mediaId: String(mediaId), position: 0 } });
    if (post.bakedFile) fs.rmSync(filePath(post.bakedFile), { force: true });
    await db.post.update({ where: { id }, data: { bakedFile: null, enabled: true } });
    await log("info", "queue", "Video replaced; rescheduling at the same time", id);
    return NextResponse.json(await pushPost(id, "schedule"));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
