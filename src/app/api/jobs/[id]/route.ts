import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { approveOutput, remakeOutput } from "@/lib/jobs-db";

type Ctx = { params: Promise<{ id: string }> };

// Body: { action: "retry" | "cancel" | "approve" (caption?, title?) | "remake" (note) }
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { action, caption, title, note } = await req.json();
  if (action === "approve" || action === "remake") {
    try {
      if (action === "remake") {
        if (typeof note !== "string" || !note.trim()) return NextResponse.json({ error: "Say what to change" }, { status: 400 });
        await remakeOutput(id, note);
        return NextResponse.json({ ok: true });
      }
      const post = await approveOutput(id, { caption, title });
      return NextResponse.json({ ok: true, postId: post?.id ?? null, status: post?.status ?? null });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  const job = await db.job.findUnique({ where: { id } });
  if (!job) return NextResponse.json({ error: "No such job" }, { status: 404 });
  if (action === "retry") {
    if (job.status === "running" || job.status === "done") return NextResponse.json({ error: `It is ${job.status}` }, { status: 409 });
    await db.job.update({ where: { id }, data: { status: "queued", dueAt: new Date(), attempts: 0, error: null } });
  } else if (action === "cancel") {
    if (job.status === "done") return NextResponse.json({ error: "Already done" }, { status: 409 });
    await db.job.update({ where: { id }, data: { status: "cancelled", leaseUntil: null } });
    // A reel added by link that was never briefed has nothing left to review: take it off the Review page.
    if (job.kind === "brief" && job.referenceId) {
      await db.reference.updateMany({ where: { id: job.referenceId, status: "new" }, data: { status: "cancelled", decidedAt: new Date() } });
    }
  } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
