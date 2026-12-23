// Pure rules for the system manager's key (/api/manager): the fixed list of things it can see and do, and how it names times and posts.
import { localDate, localToUtc } from "./pipeline.ts";

export const SEE = ["today", "queue", "failed", "jobs", "job", "profile", "characters", "reels", "planner", "carousels", "credits", "stats", "log", "folder-plan", "folders", "sounds"] as const;
export const DO = ["retry", "pause", "resume", "move", "edit", "cancel-job", "retry-job", "carousel", "add-reel", "add-accounts", "posts-per-week", "videos", "schedule", "sound", "log-credits", "book-folder", "stop-folder"] as const;
export type See = (typeof SEE)[number];
export type Do = (typeof DO)[number];
export const isSee = (x: string): x is See => (SEE as readonly string[]).includes(x);
export const isDo = (x: string): x is Do => (DO as readonly string[]).includes(x);

/** A refusal the manager reads and passes on: the hub says no on purpose. */
export class Refused extends Error {}

export const LEAD_MIN = 10; // a new time is at least this far ahead
export const FREEZE_MIN = 5; // a post this close to its time is left alone: it may already be going out
export const AHEAD_DAYS = 60;

/** "2026-12-24 17:30" (or with a T) in the hub's time zone -> the instant. Refuses anything unclear, past or far away. */
export function parseTime(text: unknown, tz: string, now = new Date()) {
  const m = String(text ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (!m) throw new Refused("Give the time as 2026-12-24 17:30, Italian time");
  const [y, mo, d, h, min] = m.slice(1).map(Number);
  const at = localToUtc(y, mo, d, h * 60 + min, tz);
  const back = localDate(at, tz);
  if (h > 23 || min > 59 || back.y !== y || back.m !== mo || back.d !== d || back.minute !== h * 60 + min) throw new Refused("That date or time doesn't exist");
  if (at.getTime() < now.getTime() + LEAD_MIN * 60_000) throw new Refused(`Pick a time at least ${LEAD_MIN} minutes from now`);
  if (at.getTime() > now.getTime() + AHEAD_DAYS * 86400_000) throw new Refused(`Pick a time within ${AHEAD_DAYS} days`);
  return at;
}

/** Posts and jobs are named by the end of their id, which is short enough to type. */
export const shortId = (id: string) => id.slice(-6);
export function cleanShortId(text: unknown) {
  const s = String(text ?? "").trim().toLowerCase();
  if (!/^[a-z0-9]{6,40}$/.test(s)) throw new Refused("Give the id as `hub see` shows it, for example k3x9ab");
  return s;
}

/** The one profile a name means: the exact name or Instagram name first, then a part of the name when only one has it. */
export function matchProfile<T extends { name: string; handles: string[] }>(text: unknown, all: T[]): T {
  const q = String(text ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!q) throw new Refused("Which profile?");
  const exact = all.filter((g) => g.name.toLowerCase() === q || g.handles.some((h) => h.toLowerCase() === q));
  const found = exact.length ? exact : all.filter((g) => g.name.toLowerCase().includes(q));
  if (found.length === 1) return found[0];
  throw new Refused(found.length ? `"${q}" could be: ${found.map((g) => g.name).join(", ")}` : `No profile "${q}". There are: ${all.map((g) => g.name).join(", ")}`);
}

/** Why a post can't be changed now, or null. Only a post that is still fully ahead can. */
export function whyFixed(p: { enabled: boolean; scheduledAt: Date | null; targets: { status: string }[] }, now = new Date()) {
  if (p.targets.some((t) => t.status === "published")) return "It is already out on at least one platform";
  if (!p.scheduledAt) return "It has no time yet: it is a draft in the panel";
  if (p.enabled && p.scheduledAt.getTime() < now.getTime() + FREEZE_MIN * 60_000) return "It is going out now or its time has passed";
  return null;
}
