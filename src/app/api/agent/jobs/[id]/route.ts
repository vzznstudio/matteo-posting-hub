import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { jobContext } from "@/lib/jobs-db";
import { swapFailedReel } from "@/lib/plan";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const ctx = await jobContext((await params).id);
  return ctx ? NextResponse.json(ctx) : NextResponse.json({ error: "No such job" }, { status: 404 });
}

// Progress and outcome. Body: { note?, status?: "done"|"failed"|"deferred", error?, retryInMinutes?, render? }
// `render` keeps the Higgsfield job a slow render is waiting on, so the next run picks it up
// instead of paying for a new one; null clears it.
// A note also renews the lease: a run that keeps reporting is alive.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { id } = await params;
  const b = await req.json();
  const job = await db.job.findUnique({ where: { id } });
  if (!job) return NextResponse.json({ error: "No such job" }, { status: 404 });
  const data: Record<string, unknown> = {};
  if (typeof b.note === "string") { data.note = b.note.slice(0, 500); data.leaseUntil = new Date(Date.now() + 90 * 60_000); }
  if (b.render !== undefined) {
    const p = job.payload && typeof job.payload === "object" && !Array.isArray(job.payload) ? (job.payload as Record<string, unknown>) : {};
    data.payload = { ...p, render: b.render && typeof b.render === "object" ? b.render : undefined };
  }
  // Awaiting approval: only the person decides now.
  if (job.status === "review" && b.status) return NextResponse.json({ ok: true, ignored: "The video is waiting for approval" });
  if (["done", "failed", "deferred"].includes(b.status)) {
    data.status = b.status;
    data.leaseUntil = null;
    if (b.status === "deferred") data.dueAt = new Date(Date.now() + Math.min(24 * 60, Math.max(5, Number(b.retryInMinutes) || 60)) * 60_000);
    if (b.error) data.error = String(b.error).slice(0, 2000);
    await log(b.status === "failed" ? "error" : "info", "pipeline", `${job.kind} job ${id}: ${b.status}${b.error ? ` (${String(b.error).slice(0, 200)})` : ""}`);
  }
  await db.job.update({ where: { id }, data });
  // A failed video still gets its slot filled: the next reel in that character's queue takes it (once).
  if (b.status === "failed" && job.kind === "generate") await swapFailedReel(id).catch(() => null);
  return NextResponse.json({ ok: true });
}
