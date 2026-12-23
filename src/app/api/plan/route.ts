import { NextResponse } from "next/server";
import { db, getSettings } from "@/lib/db";
import { log } from "@/lib/log";
import { planWeek, setMakeVideos } from "@/lib/plan";

// Body: { action: "plan", week: 0 | 1 } fills that week's free slots from the queues (0 = this week, 1 = next).
//       { action: "videos", on: boolean } switches making videos from the plan on or off.
//       { action: "autopilot", on: boolean } daily research, pick, plan, make and schedule with no approval (turns videos on).
export async function POST(req: Request) {
  const b = await req.json();
  if (b.action === "plan") {
    try {
      return NextResponse.json(await planWeek(b.week === 0 ? 0 : 1));
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  if (b.action === "autopilot") {
    await getSettings();
    await db.settings.update({ where: { id: 1 }, data: { autopilot: !!b.on, ...(b.on ? { makeVideos: true } : {}) } });
    await log("info", "pipeline", `Autopilot turned ${b.on ? "on: research from 12 am IST the evening before, then pick, plan the day and make videos, scheduled without approval" : "off"}`);
    return NextResponse.json({ ok: true });
  }
  if (b.action === "videos") {
    return NextResponse.json({ ok: true, ...(await setMakeVideos(!!b.on)) });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
