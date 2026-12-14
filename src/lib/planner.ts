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
export type Allot = { type: ContentType; model: ModelId; length: number; perWeek: number };
export const DEFAULT_ALLOT: Allot = { type: "higgsfield", model: "magi", length: 30, perWeek: POSTS_PER_WEEK };

/** Saved in Settings.planner. Keys of `allot`: group id. */
export type PlannerConfig = { rates: Rates; folderIds: string[]; allot: Record<string, Allot> };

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
      allot[k] = { type, model, length, perWeek };
    }
  }
  const saved = (r.rates && typeof r.rates === "object" ? r.rates : {}) as Record<string, unknown>;
  // Before the model list, Magi was saved as `rate` (per 30 s) and Seedance 2.5 720p as `seedanceRate`.
  const legacy: Partial<Rates> = { magi: r.rate === undefined ? undefined : credits(r.rate, DEFAULT_RATES.magi * 2) / 2, seedance: credits(r.seedanceRate, DEFAULT_RATES.seedance) };
  const rates = Object.fromEntries(MODELS.map((m) => [m.id, credits(saved[m.id], legacy[m.id] ?? m.per15)])) as Rates;
  return {
    rates,
    folderIds: Array.isArray(r.folderIds) ? r.folderIds.filter((x): x is string => typeof x === "string").slice(0, 50) : [],
    allot,
  };
}

export function creditsPerVideo(a: Pick<Allot, "type" | "length" | "model">, rates: Rates) {
  return a.type === "higgsfield" ? Math.round(((rates[a.model] ?? 0) * a.length) / 15) : 0;
}

/* ---------- weekly schedule ---------- */

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
// One colour per group, distinct on black, in the Planner's group order (Planner page and Research > Plan).
export const GROUP_COLORS = ["#ff6b6b", "#ffa94d", "#ffd43b", "#69db7c", "#38d9a9", "#4dabf7", "#9775fa", "#f783ac", "#a9e34b", "#66d9e8", "#e599f7", "#ffc078"];
/** How much of the week's posting lands on each day: Fri-Sun heaviest, Monday lightest. */
export const DAY_WEIGHT = [0.55, 0.8, 0.9, 1, 1.5, 1.65, 1.6];
export const FIRST_MIN = 13 * 60; // 13:00
export const LAST_MIN = 23 * 60; // 23:00
export const STEP_MIN = 30;
const SLOTS = (LAST_MIN - FIRST_MIN) / STEP_MIN + 1; // 21 slots, 13:00..23:00
const PRIME = (s: number) => { const m = FIRST_MIN + s * STEP_MIN; return m >= 16 * 60 && m <= 21 * 60 + 30; }; // 16:00-21:30 cost nothing extra
const MAX_PER_DAY = 2;
const MIN_APART = 6; // two posts on one day sit at least 3 h apart

export type PlanPost = { key: string; day: number; minute: number };

/**
 * Deterministic week plan: every key gets its posts a week (7 by default), at most 2 per day (so at
 * 7 a week never more than 3 empty days in a row), spread so the whole set follows DAY_WEIGHT, at
 * 13:00-23:00 with the fewest posts sharing a time slot. Monday is the test day: every key posts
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
          const score = slotLoad[d][s] + (PRIME(s) ? 0 : 0.6);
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
