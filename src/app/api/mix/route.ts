import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { syncQueues } from "@/lib/plan";

// A character's mix. Body: { groupId, weights: { <reference group>: <percent> } }. Weights add up to 100, or all 0 (off).
export async function PATCH(req: Request) {
  const { groupId, weights } = await req.json();
  const group = await db.group.findUnique({ where: { id: String(groupId) } });
  if (!group) return NextResponse.json({ error: "That group no longer exists" }, { status: 404 });
  const names = new Set((await db.referenceGroup.findMany({ select: { name: true } })).map((r) => r.name));
  const rows = Object.entries((weights ?? {}) as Record<string, unknown>)
    .map(([rg, w]) => ({ rg, weight: Math.round(Number(w) || 0) }))
    .filter((r) => names.has(r.rg) && r.weight > 0);
  if (rows.some((r) => r.weight > 100)) return NextResponse.json({ error: "A share can't be over 100%" }, { status: 400 });
  const sum = rows.reduce((a, r) => a + r.weight, 0);
  if (rows.length && sum !== 100) return NextResponse.json({ error: `The shares add up to ${sum}%. Make them 100%.` }, { status: 400 });
  const top = [...rows].sort((a, b) => b.weight - a.weight)[0]?.rg ?? null;
  await db.$transaction([
    db.groupMix.deleteMany({ where: { groupId: group.id } }),
    db.groupMix.createMany({ data: rows.map((r) => ({ groupId: group.id, referenceGroup: r.rg, weight: r.weight })) }),
    db.group.update({ where: { id: group.id }, data: { niche: top } }), // its main reference group, for older screens
  ]);
  await syncQueues();
  return NextResponse.json({ ok: true });
}
