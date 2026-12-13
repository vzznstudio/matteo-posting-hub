import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { queueResearch } from "@/lib/jobs-db";

// "Run research" for one reference group. Body: { referenceGroupId, accounts, reels }: how many of its accounts
// this run reads (the ones researched longest ago first), and how many reels it brings back to review.
export async function POST(req: Request) {
  const { referenceGroupId, accounts, reels } = await req.json().catch(() => ({}));
  if (!referenceGroupId) return NextResponse.json({ error: "Pick a reference group" }, { status: 400 });
  try {
    const job = await queueResearch(String(referenceGroupId), Number(accounts) || 20, new Date(), Number(reels) || 10);
    if (!job) return NextResponse.json({ error: "Research for this group is already queued or running" }, { status: 409 });
    return NextResponse.json(job);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
