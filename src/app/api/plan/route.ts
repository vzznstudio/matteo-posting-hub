import { NextResponse } from "next/server";
import { db, getSettings } from "@/lib/db";
import { log } from "@/lib/log";
import { planWeek, releaseJobs } from "@/lib/plan";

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
    await getSettings();
    await db.settings.update({ where: { id: 1 }, data: { makeVideos: !!b.on } });
    let stopped = 0;
    if (!b.on) {
      // Off means nothing more is made: video jobs from the plan that haven't started are cancelled; the reels stay planned.
      const planned = await db.assignment.findMany({ where: { status: "planned", jobId: { not: null } }, select: { id: true, jobId: true } });
      const r = await db.job.updateMany({ where: { id: { in: planned.map((a) => a.jobId!) }, status: { in: ["queued", "deferred"] } }, data: { status: "cancelled" } });
      stopped = r.count;
      const cancelled = new Set((await db.job.findMany({ where: { id: { in: planned.map((a) => a.jobId!) }, status: "cancelled" }, select: { id: true } })).map((j) => j.id));
      await db.assignment.updateMany({ where: { id: { in: planned.filter((a) => cancelled.has(a.jobId!)).map((a) => a.id) } }, data: { jobId: null } });
    }
    await log("info", "pipeline", `Making videos from the plan turned ${b.on ? "on" : "off"}${stopped ? `; ${stopped} video jobs not started yet were cancelled` : ""}`);
    return NextResponse.json({ ok: true, jobs: b.on ? await releaseJobs() : 0, stopped });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
