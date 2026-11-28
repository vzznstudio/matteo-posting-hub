import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function POST(req: Request) {
  const { name } = await req.json();
  const clean = String(name ?? "").trim().slice(0, 60);
  if (!clean) return NextResponse.json({ error: "Give the folder a name" }, { status: 400 });
  return NextResponse.json(await db.folder.create({ data: { name: clean, position: await db.folder.count() } }));
}
