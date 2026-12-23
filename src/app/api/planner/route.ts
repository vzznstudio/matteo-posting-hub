import { NextResponse } from "next/server";
import { db, getSettings } from "@/lib/db";
import { cleanPlanner } from "@/lib/planner";

export async function PATCH(req: Request) {
  const saved = cleanPlanner((await getSettings()).planner);
  // The page doesn't edit the making order or the kept days, so a page opened earlier can't undo them.
  const planner = cleanPlanner({ priority: saved.priority, onlyDays: saved.onlyDays, ...(await req.json()) });
  await db.settings.upsert({ where: { id: 1 }, update: { planner }, create: { id: 1, planner } });
  return NextResponse.json(planner);
}
