import { NextResponse } from "next/server";
import { db, getSettings } from "@/lib/db";
import { approveAll, runCarousels } from "@/lib/carousels";
import { cleanCarousels } from "@/lib/carouselPlan";

// Settings of the daily carousels: any fields of CarouselConfig.
export async function PATCH(req: Request) {
  const b = await req.json();
  const c = cleanCarousels({ ...cleanCarousels((await getSettings()).carousels), ...b });
  if (c.on && (!c.enGroupId || !c.itGroupId)) return NextResponse.json({ error: "Pick the English and the Italian group first" }, { status: 400 });
  if (c.enGroupId && c.enGroupId === c.itGroupId) return NextResponse.json({ error: "English and Italian need two different groups" }, { status: 400 });
  await db.settings.update({ where: { id: 1 }, data: { carousels: c } });
  if (c.on) void runCarousels().catch(() => {});
  return NextResponse.json(c);
}

// Approve every carousel that waits.
export async function POST() {
  try {
    return NextResponse.json({ approved: await approveAll() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
