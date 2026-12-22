// Posts booked on top of the weekly plan (a one-off, a series): pure functions, shared by server and tests.
import type { PlanPost } from "./planner.ts";
import { localDate, localToUtc } from "./pipeline.ts";

export type Booked = { id: string; groupId: string; at: Date; marked: boolean }; // marked: the job's payload says extra: true
export type ExtraPost = { id: string; key: string; date: string; day: number; minute: number };

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
/** The Monday of a "2026-12-23" day, as the same kind of string. */
export function mondayOf(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return isoDay(y, m, d - ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
}

/**
 * Which booked posts come on top of the plan. A post at one of its group's planned times is that planned post. From
 * today on, any other time is extra: the planner still fills the planned times. On days gone by, a post off the planned
 * times first counts as one of that day's planned posts nothing else took (the plan may have changed since then), and
 * only what is left over is extra. A marked post is always extra.
 */
export function findExtras(booked: Booked[], plan: PlanPost[], tz: string, now = new Date()): ExtraPost[] {
  const t = localDate(now, tz);
  const today = localToUtc(t.y, t.m, t.d, 0, tz);
  const free = new Map<string, number[]>(); // "group date" -> planned minutes nothing is booked on yet
  const rows = [...booked].sort((a, b) => a.at.getTime() - b.at.getTime()).map((b) => {
    const l = localDate(b.at, tz);
    const date = isoDay(l.y, l.m, l.d);
    const slot = `${b.groupId} ${date}`;
    if (!free.has(slot)) free.set(slot, plan.filter((p) => p.key === b.groupId && p.day === l.weekday).map((p) => p.minute));
    return { b, slot, post: { id: b.id, key: b.groupId, date, day: l.weekday, minute: l.minute } };
  });
  const left = rows.filter((r) => {
    if (r.b.marked) return true;
    const mins = free.get(r.slot)!;
    const i = mins.indexOf(r.post.minute);
    if (i >= 0) mins.splice(i, 1);
    return i < 0;
  });
  return left.filter((r) => r.b.marked || r.b.at >= today || free.get(r.slot)!.shift() === undefined).map((r) => r.post);
}
