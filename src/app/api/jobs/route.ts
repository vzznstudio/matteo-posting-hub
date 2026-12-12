import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// "Run research now": queue a research job unless one is already waiting or running.
export async function POST() {
  const open = await db.job.findFirst({ where: { kind: "research", status: { in: ["queued", "running", "deferred"] } } });
  if (open) return NextResponse.json({ error: "Research is already queued or running" }, { status: 409 });
  return NextResponse.json(await db.job.create({ data: { kind: "research" } }));
}
