import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { approveReference } from "@/lib/jobs-db";
import { syncQueues } from "@/lib/plan";

type Ctx = { params: Promise<{ id: string }> };

// Body: { action: "approve", groupIds[] } | { action: "week" | "later" | "reject" | "reopen" }
// week: picked for this week's plan (videos are planned later, no job yet). later: kept for the next research's review.
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json();
  if (b.action === "approve") {
    const groupIds: string[] = Array.isArray(b.groupIds) ? b.groupIds.map(String) : [];
    if (!groupIds.length) return NextResponse.json({ error: "Pick at least one character" }, { status: 400 });
    try {
      return NextResponse.json({ made: await approveReference(id, groupIds) });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  if (b.action === "week" || b.action === "later") {
    await db.reference.update({ where: { id }, data: { status: b.action === "week" ? "selected" : "later", decidedAt: new Date() } });
    await syncQueues(); // picked: into every character's queue of its reference group; unpicked: out
    return NextResponse.json({ ok: true });
  }
  if (b.action === "reject" || b.action === "reopen") {
    // Rejecting a reel Claude hasn't watched yet also stops that work.
    if (b.action === "reject") await db.job.updateMany({ where: { referenceId: id, kind: "brief", status: { in: ["queued", "deferred"] } }, data: { status: "cancelled" } });
    await db.reference.update({ where: { id }, data: { status: b.action === "reject" ? "rejected" : "pending", decidedAt: b.action === "reject" ? new Date() : null } });
    await syncQueues();
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
