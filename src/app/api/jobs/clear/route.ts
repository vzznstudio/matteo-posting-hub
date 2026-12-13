import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Hide finished jobs (done or cancelled) from the Pipeline tab. Body: { ids?: string[] } (none = all finished).
export async function POST(req: Request) {
  const { ids } = await req.json().catch(() => ({}));
  const r = await db.job.updateMany({
    where: { status: { in: ["done", "cancelled"] }, hiddenAt: null, ...(Array.isArray(ids) && ids.length ? { id: { in: ids.map(String) } } : {}) },
    data: { hiddenAt: new Date() },
  });
  return NextResponse.json({ cleared: r.count });
}
