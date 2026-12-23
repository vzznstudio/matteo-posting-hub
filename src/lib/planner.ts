// Pure planner logic: credit maths and the weekly posting schedule. Shared by server and client.

export type ContentType = "higgsfield" | "claude" | "manual";
export const CONTENT_TYPES: { id: ContentType; label: string }[] = [
  { id: "higgsfield", label: "Higgsfield" },
  { id: "claude", label: "Claude" },
  { id: "manual", label: "Manual" },
];
export const LENGTHS = [30, 40, 50, 60];
export const POSTS_PER_WEEK = 7;
/**
 * Higgsfield video models. `per15` = default credits per 15 s, quoted from Higgsfield (9:16) and
 * linear in length. Seedance 2.0 renders at most 15 s per clip, so longer videos are several clips.
 * "magi" and "seedance" keep their ids from before the list grew, so saved choices still load.
 */
export const MODELS = [
  { id: "muse", label: "Muse Video 2.0 · 720p", per15: 15 }, // launch price, 1 credit a second; about 2.75 was reported as the regular one
  { id: "magi", label: "Magi 2.0 · 1080p", per15: 37.5 },
  { id: "s25_480", label: "Seedance 2.5 · 480p", per15: 45 },
  { id: "seedance", label: "Seedance 2.5 · 720p", per15: 105 },
  { id: "s25_1080", label: "Seedance 2.5 · 1080p", per15: 240 },
  { id: "s20_720", label: "Seedance 2.0 · 720p", per15: 67.5 },
  { id: "s20_1080", label: "Seedance 2.0 · 1080p", per15: 180 },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];
export type Rates = Record<ModelId, number>;
export const DEFAULT_RATES = Object.fromEntries(MODELS.map((m) => [m.id, m.per15])) as Rates;

export const FREQUENCIES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]; // posts a week; 0 = paused, 14 = 2 a day, the most the plan allows
export type Allot = { type: ContentType; model: ModelId; length: number; perWeek: number; since?: string }; // since: when the type, model or length last changed; real costs count from then
export const DEFAULT_ALLOT: Allot = { type: "higgsfield", model: "muse", length: 30, perWeek: POSTS_PER_WEEK };

/**
 * Saved in Settings.planner. Keys of `allot`: group id. `priority`: folder ids, the first one's videos are made first.
 * `onlyDays`: dates ("2026-12-24", hub time zone) kept for some folders; the other groups don't post then.
 */
export type PlannerConfig = { rates: Rates; folderIds: string[]; allot: Record<string, Allot>; priority: string[]; onlyDays: Record<string, string[]> };

/** Whether a folder's groups post on that date: every day, except the ones kept for other folders. */
export const postsOn = (planner: Pick<PlannerConfig, "onlyDays">, folderId: string | null, date: string) =>
  !planner.onlyDays[date] || (!!folderId && planner.onlyDays[date].includes(folderId));

/** A folder's place in the making order, 0 first; folders not in the list come last. */
export const folderRank = (planner: Pick<PlannerConfig, "priority">, folderId: string | null) => {
  const i = folderId ? planner.priority.indexOf(folderId) : -1;
  return i < 0 ? planner.priority.length : i;
};

export function cleanPlanner(raw: unknown): PlannerConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const credits = (v: unknown, fallback: number) => {
    const n = Number(v);
    return v !== undefined && v !== null && v !== "" && Number.isFinite(n) && n >= 0 && n <= 10000 ? Math.round(n * 10) / 10 : fallback;
  };
  const allot: Record<string, Allot> = {};
  if (r.allot && typeof r.allot === "object") {
    for (const [k, v] of Object.entries(r.allot as Record<string, Allot>)) {
      if (k.length > 120 || !v) continue;
      const type = CONTENT_TYPES.some((t) => t.id === v.type) ? v.type : DEFAULT_ALLOT.type;
      const model = MODELS.some((m) => m.id === v.model) ? v.model : DEFAULT_ALLOT.model;
      const length = LENGTHS.includes(Number(v.length)) ? Number(v.length) : DEFAULT_ALLOT.length;
      const perWeek = FREQUENCIES.includes(Number(v.perWeek)) ? Number(v.perWeek) : DEFAULT_ALLOT.perWeek;
      allot[k] = { type, model, length, perWeek, ...(typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? { since: v.since } : {}) };
    }
  }
  const saved = (r.rates && typeof r.rates === "object" ? r.rates : {}) as Record<string, unknown>;
  // Before the model list, Magi was saved as `rate` (per 30 s) and Seedance 2.5 720p as `seedanceRate`.
  const legacy: Partial<Rates> = { magi: r.rate === undefined ? undefined : credits(r.rate, DEFAULT_RATES.magi * 2) / 2, seedance: credits(r.seedanceRate, DEFAULT_RATES.seedance) };
  const rates = Object.fromEntries(MODELS.map((m) => [m.id, credits(saved[m.id], legacy[m.id] ?? m.per15)])) as Rates;
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))].slice(0, 50) : []);
  const onlyDays: Record<string, string[]> = {};
  if (r.onlyDays && typeof r.onlyDays === "object") {
    for (const [day, v] of Object.entries(r.onlyDays)) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && ids(v).length) onlyDays[day] = ids(v);
  }
  return {
    rates,
    folderIds: Array.isArray(r.folderIds) ? r.folderIds.filter((x): x is string => typeof x === "string").slice(0, 50) : [],
    allot,
    priority: ids(r.priority),
    onlyDays,
  };
}

export function creditsPerVideo(a: Pick<Allot, "type" | "length" | "model">, rates: Rates) {
  return a.type === "higgsfield" ? Math.round(((rates[a.model] ?? 0) * a.length) / 15) : 0;
}

/** What a group's finished videos really cost: averages over the last weeks, for its present type, model and length. */
export type RealCost = { credits: number; seconds: number; videos: number; since?: string };
export const REAL_MIN = 3; // fewer finished videos than this say too little

/** Expected credits for one video of a group: what its videos really cost, or the price list until there are enough of them. */
export function expectedCredits(a: Allot, rates: Rates, real?: RealCost) {
  return a.type === "higgsfield" && real && real.videos >= REAL_MIN && real.since === a.since ? real.credits : creditsPerVideo(a, rates);
}

/** Averages per group from the credits and the seconds of each finished video. */
export function realCosts(videos: { groupId: string; at: Date; credits: number; seconds: number }[], allot: Record<string, Allot>): Record<string, RealCost> {
  const out: Record<string, RealCost> = {};
  for (const id of new Set(videos.map((v) => v.groupId))) {
    const since = allot[id]?.since;
    const mine = videos.filter((v) => v.groupId === id && v.credits > 0 && (!since || v.at >= new Date(since)));
    if (!mine.length) continue;
    const avg = (f: (v: (typeof mine)[number]) => number) => Math.round(mine.reduce((n, v) => n + f(v), 0) / mine.length);
    out[id] = { credits: avg((v) => v.credits), seconds: avg((v) => v.seconds), videos: mine.length, ...(since ? { since } : {}) };
  }
  return out;
}

/* ---------- weekly schedule ---------- */

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
// One colour per group, distinct on black, in the Planner's group order (Planner page and Research > Plan).
export const GROUP_COLORS = ["#ff6b6b", "#ffa94d", "#ffd43b", "#69db7c", "#38d9a9", "#4dabf7", "#9775fa", "#f783ac", "#a9e34b", "#66d9e8", "#e599f7", "#ffc078"];
/** How much of the week's posting lands on each day: Fri-Sun heaviest, Monday lightest. */
export const DAY_WEIGHT = [0.55, 0.8, 0.9, 1, 1.5, 1.65, 1.6];
export const FIRST_MIN = 16 * 60; // 16:00
export const LAST_MIN = 18 * 60; // 18:00
export const STEP_MIN = 10;
const SLOTS = (LAST_MIN - FIRST_MIN) / STEP_MIN + 1; // 13 slots, 16:00..18:00
const MAX_PER_DAY = 2;
const MIN_APART = 6; // slots: two posts of one account on one day sit at least 1 h apart (must stay <= (SLOTS - 1) / 2, or the second has no place)

export type PlanPost = { key: string; day: number; minute: number };

/**
 * Deterministic week plan: every key gets its posts a week (7 by default), at most 2 per day (so at
 * 7 a week never more than 3 empty days in a row), spread so the whole set follows DAY_WEIGHT, at
 * 16:00-18:00 with the fewest posts sharing a time slot. Monday is the test day: every key posts
 * exactly once on Monday, and the rest of its posts go Tuesday to Sunday.
 */
export function schedule(keys: string[], perWeek: number | ((key: string) => number) = POSTS_PER_WEEK): PlanPost[] {
  if (!keys.length) return [];
  const want = keys.map((k) => Math.max(0, Math.min(13, Math.round(typeof perWeek === "number" ? perWeek : perWeek(k)))));
  const total = want.reduce((a, b) => a + b, 0);
  const wSum = DAY_WEIGHT.reduce((a, b) => a + b, 0);
  const target = DAY_WEIGHT.map((w) => (total * w) / wSum);
  const dayLoad = Array(7).fill(0);
  const slotLoad = DAYS.map(() => Array(SLOTS).fill(0));
  const out: PlanPost[] = [];

  // Round-robin: every account takes its 1st post, then every account its 2nd, ... so no group
  // early in the list grabs all the weekend slots.
  const counts = keys.map(() => Array(7).fill(0));
  for (let p = 0; p < Math.max(...want); p++) {
    keys.forEach((_, i) => {
      if (p >= want[i]) return;
      const count = counts[i];
      let best = -1;
      let bestScore = -Infinity;
      if (p === 0) best = 0; // the first post of every key is its Monday post
      for (let k = 0; k < 7 && p > 0; k++) {
        const d = (k + i + p) % 7; // rotate the tie-break so accounts don't all pick the same day
        if (d === 0 || count[d] >= MAX_PER_DAY) continue; // Monday holds exactly one post per key
        const score = target[d] - dayLoad[d] - (count[d] ? 0.5 : 0); // mild preference for a new day over a second post
        if (score > bestScore + 1e-9) { bestScore = score; best = d; }
      }
      count[best]++;
      dayLoad[best]++;
    });
  }

  keys.forEach((key, i) => {
    counts[i].forEach((c, d) => {
      const taken: number[] = [];
      for (let j = 0; j < c; j++) {
        let best = -1;
        let bestScore = Infinity;
        for (let k = 0; k < SLOTS; k++) {
          const s = (k + i * 5) % SLOTS;
          if (taken.some((t) => Math.abs(t - s) < MIN_APART)) continue;
          const score = slotLoad[d][s];
          if (score < bestScore - 1e-9) { bestScore = score; best = s; }
        }
        taken.push(best);
        slotLoad[d][best]++;
        out.push({ key, day: d, minute: FIRST_MIN + best * STEP_MIN });
      }
    });
  });
  return out.sort((a, b) => a.day - b.day || a.minute - b.minute);
}

export const fmtMinute = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

/** RFC 4180 CSV: quote fields holding a comma, quote or line break. */
export function toCsv(rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
