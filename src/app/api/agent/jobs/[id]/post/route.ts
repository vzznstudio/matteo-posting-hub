import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { finishGenerate } from "@/lib/jobs-db";

type Ctx = { params: Promise<{ id: string }> };

// A generate job's video is ready. Body: { mediaId, caption, title } -> scheduled on every channel of the group.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { id } = await params;
  const b = await req.json();
  try {
    const post = await finishGenerate(id, { mediaId: String(b.mediaId), caption: b.caption, title: b.title });
    return NextResponse.json({ ok: true, postId: post?.id ?? null });
  } catch (e) {
    const msg = (e as Error).message;
    await db.job.update({ where: { id }, data: { error: msg.slice(0, 2000) } }).catch(() => {});
    await log("error", "pipeline", `Couldn't schedule the video of job ${id}: ${msg.slice(0, 300)}`);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
