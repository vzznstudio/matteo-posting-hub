import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Hide decided reels from the Research page. Body: { ids: string[] }. Nothing is deleted: research still
// sees them as already picked. Reels waiting for review can't be cleared here (reject them instead).
export async function POST(req: Request) {
  const { ids } = await req.json();
  if (!Array.isArray(ids) || !ids.length) return NextResponse.json({ error: "Nothing to clear" }, { status: 400 });
  const r = await db.reference.updateMany({
    where: { id: { in: ids.map(String) }, status: { in: ["approved", "rejected", "cancelled"] }, hiddenAt: null },
    data: { hiddenAt: new Date() },
  });
  return NextResponse.json({ cleared: r.count });
}
