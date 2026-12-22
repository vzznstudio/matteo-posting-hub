// Viral pipeline timing: pure functions, shared by server and tests. Times are planned in the hub's
// time zone (Settings.timezone, Europe/Rome) and stored as UTC.
import { DEFAULT_ALLOT, schedule, type PlannerConfig } from "./planner.ts";

/** Offset of `tz` from UTC at `at`, in ms (Rome summer time: +2 h). */
export function tzOffset(at: Date, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at).map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/** Local wall time (date as y/m/d, minutes after midnight) in `tz` -> the UTC instant. */
export function localToUtc(y: number, m: number, d: number, minute: number, tz: string) {
  const guess = Date.UTC(y, m - 1, d, 0, minute);
  const first = guess - tzOffset(new Date(guess), tz);
  return new Date(guess - tzOffset(new Date(first), tz)); // second pass lands right across DST changes
}

/** Local calendar date of `at` in `tz`, and its weekday with Monday = 0. */
export function localDate(at: Date, tz: string) {
  const l = new Date(at.getTime() + tzOffset(at, tz));
  return { y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate(), weekday: (l.getUTCDay() + 6) % 7, minute: l.getUTCHours() * 60 + l.getUTCMinutes() };
}

/** Monday (y/m/d) of the week holding `at`, shifted by `weeks`. */
export function weekStart(at: Date, tz: string, weeks = 0) {
  const l = localDate(at, tz);
  const mon = new Date(Date.UTC(l.y, l.m - 1, l.d - l.weekday + weeks * 7));
  return { y: mon.getUTCFullYear(), m: mon.getUTCMonth() + 1, d: mon.getUTCDate() };
}

/**
 * Which day makes the video for a post, by the post's weekday (Mon = 0): days before the post.
 * Sunday makes Monday and Tuesday, Tuesday makes Wednesday and Thursday, Wednesday makes Friday and
 * Saturday, Thursday makes Sunday.
 */
export const GEN_DAYS_BEFORE = [1, 2, 1, 2, 2, 3, 3];
export const GEN_MINUTE = 9 * 60; // generation runs from 09:00 on its day
export const MIN_LEAD_H = 6; // a newly approved video never takes a slot sooner than this

/** When the generate job for a post at `slotAt` becomes due. Already past: now. */
export function generationDue(slotAt: Date, tz: string, now = new Date()) {
  const l = localDate(slotAt, tz);
  const due = localToUtc(l.y, l.m, l.d - GEN_DAYS_BEFORE[l.weekday], GEN_MINUTE, tz);
  return due < now ? now : due;
}

/**
 * The groups the Planner's posting plan schedules, in its order (folder order, then group order):
 * groups in the planned folders, minus manual and paused ones. Same keys and order as the Posting
 * plan page, so schedule() gives the same times there and here.
 */
export function plannedGroupIds(groups: { id: string; folderId: string | null }[], folderOrder: string[], planner: PlannerConfig) {
  const idx = new Map(folderOrder.map((f, i) => [f, i]));
  const allot = (id: string) => planner.allot[id] ?? DEFAULT_ALLOT;
  return groups
    .filter((g) => g.folderId && planner.folderIds.includes(g.folderId))
    .sort((a, b) => (idx.get(a.folderId!) ?? 0) - (idx.get(b.folderId!) ?? 0)) // stable: keeps group order inside a folder
    .filter((g) => allot(g.id).type !== "manual" && allot(g.id).perWeek > 0)
    .map((g) => g.id);
}

/** The planned post times of `groupId` for the next `weeks` weeks, never sooner than MIN_LEAD_H, earliest first. */
export function groupSlots(groupId: string, plannedIds: string[], planner: PlannerConfig, tz: string, now = new Date(), weeks = 3) {
  const plan = schedule(plannedIds, (k) => (planner.allot[k] ?? DEFAULT_ALLOT).perWeek).filter((p) => p.key === groupId);
  const earliest = now.getTime() + MIN_LEAD_H * 3600_000;
  const out: Date[] = [];
  for (let w = 0; w < weeks; w++) {
    const s = weekStart(now, tz, w);
    for (const p of plan) {
      const at = localToUtc(s.y, s.m, s.d + p.day, p.minute, tz);
      if (at.getTime() >= earliest) out.push(at);
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** Sunday 00:30 (local) of the week holding `at`: when the weekly research run is due. */
export function researchDue(at: Date, tz: string) {
  const s = weekStart(at, tz);
  return localToUtc(s.y, s.m, s.d + 6, 30, tz);
}

const RESERVED = new Set(["p", "reel", "reels", "explore", "stories", "accounts", "direct", "tv"]);
/** "@a, https://instagram.com/b/ c" -> usernames, lower case, no duplicates; anything else in `bad`. */
export function parseHandles(text: string) {
  const handles: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/).filter(Boolean)) {
    const fromUrl = raw.match(/instagram\.com\/([A-Za-z0-9._]+)/i)?.[1];
    const h = (fromUrl ?? raw).replace(/^@/, "").replace(/\/+$/, "").toLowerCase();
    if (/^[a-z0-9._]{1,30}$/.test(h) && !RESERVED.has(h)) { if (!handles.includes(h)) handles.push(h); } else bad.push(raw);
  }
  return { handles, bad };
}

/**
 * Accounts per automatic research job. A run must end within the runner's 150 minutes and sends its picks near the end:
 * 14 accounts with the 90-day pass took 123. A longer list rotates over several runs. Runs started by hand can take more.
 */
export const AUTO_ACCOUNTS_PER_RUN = 14;

/** The `n` accounts researched longest ago (never first), keeping the list's order among equals. */
export function pickHandles(handles: string[], researchedAt: Record<string, string>, n: number) {
  return handles
    .map((h, i) => ({ h, i, at: researchedAt[h] ? Date.parse(researchedAt[h]) : 0 }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .slice(0, Math.max(0, n))
    .map((x) => x.h);
}

/**
 * Days of posts a reference group's pool still covers for its neediest page: the pool reels that page hasn't used,
 * over its posts a day. Pages that don't post from the group are left out.
 */
export function poolDays(pages: { unused: number; perWeek: number }[]) {
  const days = pages.filter((p) => p.perWeek > 0).map((p) => (p.unused / p.perWeek) * 7);
  return days.length ? Math.min(...days) : Infinity;
}

/** The shortcode of an Instagram reel or post link, or null. */
export function shortcodeOf(url: string) {
  return String(url ?? "").match(/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/([\w-]+)/i)?.[1] ?? null;
}

/**
 * How many of this week's `slots` each reference group gets, by weight, made fair over a window: each
 * group is owed weight x (slots in the window) minus what it got in the window's earlier weeks, and this
 * week's slots go to whoever is owed most (largest remainder). Stateless, so re-planning a week gives the
 * same answer. `got` = reels it already had in the earlier weeks of the window; `prior` = their slots.
 */
export function quotas(slots: number, mix: { rg: string; weight: number; got: number }[], prior: number) {
  const live = mix.filter((m) => m.weight > 0);
  const W = live.reduce((a, m) => a + m.weight, 0);
  const out: Record<string, number> = Object.fromEntries(mix.map((m) => [m.rg, 0]));
  if (!W || slots <= 0) return out;
  const total = prior + slots;
  let owed = live.map((m) => ({ rg: m.rg, want: Math.max(0, (total * m.weight) / W - m.got) }));
  const sum = owed.reduce((a, o) => a + o.want, 0);
  owed = sum > 0 ? owed.map((o) => ({ ...o, want: (o.want * slots) / sum })) : live.map((m) => ({ rg: m.rg, want: (slots * m.weight) / W }));
  for (const o of owed) out[o.rg] = Math.floor(o.want);
  let left = slots - Object.values(out).reduce((a, b) => a + b, 0);
  for (const o of [...owed].sort((a, b) => (b.want - Math.floor(b.want)) - (a.want - Math.floor(a.want)) || b.want - a.want)) {
    if (left <= 0) break;
    out[o.rg]++; left--;
  }
  return out;
}

/** Spread reference groups through a week: [A,A,A,B,B,C] -> A,B,A,C,A,B (the biggest share keeps its lead). */
export function interleave<T>(byGroup: Record<string, T[]>) {
  const left = Object.entries(byGroup).map(([k, v]) => ({ k, v: [...v], n: v.length }));
  const out: { group: string; item: T }[] = [];
  const total = left.reduce((a, x) => a + x.n, 0);
  for (let i = 0; i < total; i++) {
    // next: the group that has used the smallest part of its share so far (ties: the bigger share)
    const next = left.filter((x) => x.v.length).sort((a, b) => (a.n - a.v.length) / a.n - (b.n - b.v.length) / b.n || b.n - a.n)[0];
    out.push({ group: next.k, item: next.v.shift()! });
  }
  return out;
}

type Ranked = { score?: number | null; views?: number | null } | undefined;
/**
 * Best reel first: the story score research gives drama and cartoon reels (how strongly people react to the
 * story, 0-100), then the most viewed. No score (workouts, reels added by link) counts as 50.
 */
export const bestFirst = (a: Ranked, b: Ranked) => (b?.score ?? 50) - (a?.score ?? 50) || (b?.views ?? 0) - (a?.views ?? 0);

/** Fewest views a find needs, per reference group: the same floors research ranks with (hub-worker/references/research.md). */
const MIN_VIEWS: Record<string, number> = { drama: 1_000_000, cartoons: 100_000 };
const MIN_VIEWS_OTHER = 50_000;
const NO_STORY = 20; // scored below this: an advert, or nothing to remake

/** On autopilot nobody reviews finds: one with enough views goes into the pending queue, the rest are kept for later. */
export const autoPlace = (r: { niche: string; views?: number | null; score?: number | null }): "selected" | "later" =>
  (r.views ?? 0) >= (MIN_VIEWS[r.niche] ?? MIN_VIEWS_OTHER) && (r.score ?? 50) >= NO_STORY ? "selected" : "later";
