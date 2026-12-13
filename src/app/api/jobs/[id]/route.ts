import { NextResponse } from "next/server";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

// Body: { action: "retry" | "cancel" }
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { action } = await req.json();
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
