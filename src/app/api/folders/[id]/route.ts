import { NextResponse } from "next/server";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();
  if (typeof body.research === "boolean" && body.name === undefined) {
    return NextResponse.json(await db.folder.update({ where: { id }, data: { research: body.research } }));
  }
  const name = String(body.name ?? "").trim().slice(0, 60);
  if (!name) return NextResponse.json({ error: "Give the folder a name" }, { status: 400 });
  return NextResponse.json(await db.folder.update({ where: { id }, data: { name } }));
}

// Groups inside move back to "Ungrouped" (FK is ON DELETE SET NULL).
export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  await db.folder.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
