import "server-only";
import { db, getSettings } from "./db";
import { cleanPlanner, DEFAULT_ALLOT, expectedCredits, schedule } from "./planner";
import { localToUtc, plannedGroupIds, weekStart } from "./pipeline";
import { getExtras, getHeld } from "./extrasData";
import { getRealCosts } from "./costs";
import { isoDay } from "./extras";

export type CreditRowDTO = { id: string; at: string; time: string; group: string; kind: string; model: string; seconds: number | null; credits: number; what: string; jobId: string | null; url: string | null; account: number };
export type CreditDayDTO = { key: string; label: string; actual: number; planned: number; extra: number; extraPosts: string[]; videos: number; images: number; rows: CreditRowDTO[] };
export type CreditAccountDTO = { group: string; videos: number; actual: number; planned: number; extraPosts: number; perVideoPlanned: number };
export type CreditWeekDTO = { key: string; label: string; current: boolean; actual: number; planned: number; extra: number; days: CreditDayDTO[]; accounts: CreditAccountDTO[] };

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Higgsfield credits actually spent (CreditUse, reported by Claude after every generation), per week
 * (Mon-Sun, Italy time) and day, against what the Planner plans: each planned post costs
 * what a video of its group really costs on average (expectedCredits), on the day the plan puts it. Posts booked on top of the plan are
 * counted the same way: `planned` includes them, `extra` is their part of it.
 */
export async function getCreditWeeks(weeks = 8): Promise<CreditWeekDTO[]> {
  const s = await getSettings();
  const tz = s.timezone;
  const planner = cleanPlanner(s.planner);
  const now = new Date();
  const [groups, folders] = await Promise.all([
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, folderId: true } }),
    db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } }),
  ]);
  const name = new Map(groups.map((g) => [g.id, g.name]));
  const planned = plannedGroupIds(groups, folders.map((f) => f.id), planner);
  const plan = schedule(planned, (k) => (planner.allot[k] ?? DEFAULT_ALLOT).perWeek);
  const real = await getRealCosts(planner, now);
  const cpv = (id: string) => expectedCredits(planner.allot[id] ?? DEFAULT_ALLOT, planner.rates, real[id]);
  const held = await getHeld(plan, planner, new Map(groups.map((g) => [g.id, g.folderId])), tz);

  const first = weekStart(now, tz, -(weeks - 1));
  const from = localToUtc(first.y, first.m, first.d, 0, tz);
  const rows = await db.creditUse.findMany({ where: { at: { gte: from } }, orderBy: { at: "asc" } });

  const extras = await getExtras(from, plan, planner, real, tz, now);

  const out: CreditWeekDTO[] = [];
  for (let w = 0; w > -weeks; w--) {
    const ws = weekStart(now, tz, w);
    const start = localToUtc(ws.y, ws.m, ws.d, 0, tz), end = localToUtc(ws.y, ws.m, ws.d + 7, 0, tz);
    const mine = rows.filter((r) => r.at >= start && r.at < end);
    if (w < 0 && !mine.length) continue;
    const dates = Array.from({ length: 7 }, (_, d) => isoDay(ws.y, ws.m, ws.d + d));
    const wx = extras.filter((e) => dates.includes(e.date));
    const days: CreditDayDTO[] = [];
    for (let d = 0; d < 7; d++) {
      const ds = localToUtc(ws.y, ws.m, ws.d + d, 0, tz), de = localToUtc(ws.y, ws.m, ws.d + d + 1, 0, tz);
      const dr = mine.filter((r) => r.at >= ds && r.at < de);
      const dx = wx.filter((e) => e.date === dates[d]);
      const extra = r1(dx.reduce((a, e) => a + e.credits, 0));
      const label = ds.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" });
      days.push({
        key: `${ws.y}-${ws.m}-${ws.d + d}`, label,
        actual: r1(dr.reduce((a, r) => a + r.credits, 0)),
        planned: r1(plan.filter((p) => p.day === d && !held.some((h) => h.date === dates[d] && h.key === p.key && h.minute === p.minute)).reduce((a, p) => a + cpv(p.key), 0) + extra),
        extra, extraPosts: dx.map((e) => e.group),
        videos: dr.filter((r) => r.kind === "video").length, images: dr.filter((r) => r.kind === "image").length,
        rows: dr.map((r) => ({
          id: r.id, at: r.at.toISOString(), time: r.at.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }),
          group: r.groupId ? name.get(r.groupId) ?? "deleted group" : "-", kind: r.kind, model: r.model, seconds: r.seconds, credits: r1(r.credits), what: r.what, jobId: r.jobId, url: r.url, account: r.account,
        })),
      });
    }
    const ids = [...new Set([...planned, ...wx.map((e) => e.key), ...mine.map((r) => r.groupId).filter((x): x is string => !!x)])];
    const accounts = ids.map((id) => {
      const g = mine.filter((r) => r.groupId === id);
      const perWeek = plan.filter((p) => p.key === id).length - held.filter((h) => h.key === id && dates.includes(h.date)).length;
      const gx = wx.filter((e) => e.key === id);
      return { group: name.get(id) ?? "deleted group", videos: new Set(g.filter((r) => r.kind === "video" && r.jobId).map((r) => r.jobId)).size, actual: r1(g.reduce((a, r) => a + r.credits, 0)), planned: r1(perWeek * cpv(id) + gx.reduce((a, e) => a + e.credits, 0)), extraPosts: gx.length, perVideoPlanned: cpv(id) };
    }).filter((a) => a.actual || a.planned);
    const label = `${start.toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "short" })} – ${new Date(end.getTime() - 1).toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "short" })}`;
    out.push({ key: start.toISOString(), label, current: w === 0, actual: r1(mine.reduce((a, r) => a + r.credits, 0)), planned: r1(days.reduce((a, d) => a + d.planned, 0)), extra: r1(days.reduce((a, d) => a + d.extra, 0)), days, accounts });
  }
  return out;
}
