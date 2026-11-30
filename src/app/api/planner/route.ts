import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cleanPlanner } from "@/lib/planner";

export async function PATCH(req: Request) {
  const planner = cleanPlanner(await req.json());
  await db.settings.upsert({ where: { id: 1 }, update: { planner }, create: { id: 1, planner } });
  return NextResponse.json(planner);
}
