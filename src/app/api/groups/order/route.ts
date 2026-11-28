import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Body: { ids: string[], hidden?: string[] } — full group order, plus which groups to hide from Create.
export async function POST(req: Request) {
  const { ids, hidden } = await req.json();
  if (!Array.isArray(ids)) return NextResponse.json({ error: "Nothing to reorder" }, { status: 400 });
  const hide = new Set<string>(Array.isArray(hidden) ? hidden : []);
  await db.$transaction(
    ids.map((id: string, position: number) =>
      db.group.update({ where: { id }, data: { position, ...(Array.isArray(hidden) ? { hidden: hide.has(id) } : {}) } }),
    ),
  );
  return NextResponse.json({ ok: true });
}
