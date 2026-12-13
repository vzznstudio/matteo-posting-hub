import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseHandles } from "@/lib/pipeline";

type Ctx = { params: Promise<{ id: string }> };

// Body: { name?, handles?: string (free text) | string[] (replaces), addHandles?: string (free text, merged), groupIds?: string[] }
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json();
  const rg = await db.referenceGroup.findUnique({ where: { id } });
  if (!rg) return NextResponse.json({ error: "That reference group no longer exists" }, { status: 404 });
  const name = typeof b.name === "string" ? b.name.trim().toLowerCase().slice(0, 40) : rg.name;
  if (!name) return NextResponse.json({ error: "Give it a name" }, { status: 400 });
  if (name !== rg.name && (await db.referenceGroup.findUnique({ where: { name } }))) return NextResponse.json({ error: `"${name}" already exists` }, { status: 409 });
  let handles = rg.handles;
  let bad: string[] = [];
  if (b.handles !== undefined) ({ handles, bad } = parseHandles(Array.isArray(b.handles) ? b.handles.join(" ") : String(b.handles)));
  if (typeof b.addHandles === "string") {
    const add = parseHandles(b.addHandles);
    bad = add.bad;
    handles = [...handles, ...add.handles.filter((h) => !handles.includes(h))];
  }
  if (bad.length) return NextResponse.json({ error: `Not Instagram accounts: ${bad.slice(0, 5).join(", ")}` }, { status: 400 });

  await db.$transaction(async (tx) => {
    const rankBy = b.rankBy === "views" || b.rankBy === "outlier" ? b.rankBy : undefined;
    await tx.referenceGroup.update({ where: { id }, data: { name, handles: handles.slice(0, 200), ...(rankBy ? { rankBy } : {}) } });
    if (name !== rg.name) {
      // Groups and references are joined by name: carry the rename over.
      await tx.group.updateMany({ where: { niche: rg.name }, data: { niche: name } });
      await tx.reference.updateMany({ where: { niche: rg.name }, data: { niche: name } });
      await tx.groupMix.updateMany({ where: { referenceGroup: rg.name }, data: { referenceGroup: name } });
      await tx.assignment.updateMany({ where: { referenceGroup: rg.name }, data: { referenceGroup: name } });
    }
    if (Array.isArray(b.groupIds)) {
      const ids = b.groupIds.map(String);
      await tx.group.updateMany({ where: { niche: name, id: { notIn: ids } }, data: { niche: null } });
      await tx.group.updateMany({ where: { id: { in: ids } }, data: { niche: name } }); // a group is in one reference group
    }
  });
  return NextResponse.json({ ok: true, handles });
}

// Posting groups leave it; its past references stay as they are.
export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  const rg = await db.referenceGroup.findUnique({ where: { id } });
  if (!rg) return NextResponse.json({ ok: true });
  await db.$transaction([
    db.group.updateMany({ where: { niche: rg.name }, data: { niche: null } }),
    db.groupMix.deleteMany({ where: { referenceGroup: rg.name } }),
    db.assignment.deleteMany({ where: { referenceGroup: rg.name, status: "queued" } }),
    db.referenceGroup.delete({ where: { id } }),
  ]);
  return NextResponse.json({ ok: true });
}
