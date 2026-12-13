import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Body: { name }
export async function POST(req: Request) {
  const { name } = await req.json();
  const n = String(name ?? "").trim().toLowerCase().slice(0, 40);
  if (!n) return NextResponse.json({ error: "Give it a name" }, { status: 400 });
  if (await db.referenceGroup.findUnique({ where: { name: n } })) return NextResponse.json({ error: `"${n}" already exists` }, { status: 409 });
  const position = await db.referenceGroup.count();
  return NextResponse.json(await db.referenceGroup.create({ data: { name: n, position } }));
}
