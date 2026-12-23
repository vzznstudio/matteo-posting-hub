// Pure rules for booking a folder of reels at a fixed interval.
import { localToUtc } from "./pipeline.ts";

const MIN = 60_000, HOUR = 60 * MIN;
export const MIN_EVERY = 30; // minutes
export const LEAD = 30 * MIN; // the first reel needs this long to be copied and sent

/** "5h", "5 hours", "90m", "1d" or a number of hours, in minutes. */
export function parseEvery(v: unknown) {
  const m = String(v ?? "").trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(m|min|minutes?|h|hours?|d|days?)?$/);
  if (!m) throw new Error('Say how often, e.g. "5h", "90m" or "1d"');
  const unit = m[2]?.[0] ?? "h";
  const minutes = Math.round(Number(m[1]) * (unit === "m" ? 1 : unit === "d" ? 1440 : 60));
  if (minutes < MIN_EVERY) throw new Error(`At least ${MIN_EVERY} minutes between two reels`);
  if (minutes > 14 * 1440) throw new Error("At most 14 days between two reels");
  return minutes;
}

/** "2026-12-24 18:00" in the hub's time zone. Empty: the first full hour that is at least an hour away. */
export function parseStart(v: unknown, tz: string, now: Date) {
  const s = String(v ?? "").trim();
  if (!s) return new Date(Math.ceil((now.getTime() + HOUR) / HOUR) * HOUR);
  const m = s.match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)$/);
  if (!m) throw new Error('Write the start as "2026-12-24 18:00" (Italian time)');
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate() || h > 23 || mi > 59) throw new Error("That start date doesn't exist");
  const at = localToUtc(y, mo, d, h * 60 + mi, tz);
  if (at.getTime() < now.getTime() + LEAD) throw new Error("The start must be at least 30 minutes from now");
  return at;
}

export const slots = (start: Date, everyMinutes: number, n: number) => Array.from({ length: n }, (_, i) => new Date(start.getTime() + i * everyMinutes * MIN));

/** Where a reel goes when its time passed before it was ready: after the last one, keeping the rhythm. */
export function lateSlot(last: Date, everyMinutes: number, now: Date) {
  let t = last.getTime();
  do t += everyMinutes * MIN; while (t < now.getTime() + LEAD);
  return new Date(t);
}
