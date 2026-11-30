// Pure planner logic: credit maths and the weekly posting schedule. Shared by server and client.

export type ContentType = "higgsfield" | "claude" | "manual";
export const CONTENT_TYPES: { id: ContentType; label: string }[] = [
  { id: "higgsfield", label: "Higgsfield" },
  { id: "claude", label: "Claude" },
  { id: "manual", label: "Manual" },
];
export const LENGTHS = [30, 40, 50, 60];
export const POSTS_PER_WEEK = 7;
export const DEFAULT_RATE = 75; // Higgsfield credits per 30 s (Magi 2.0, 1080p)
export const DEFAULT_SEEDANCE_RATE = 105; // Higgsfield credits per 15 s (Seedance 2.5, 720p)

/** Higgsfield video models: `per` is the clip length (s) that `rate` / `seedanceRate` buys. */
export type ModelId = "magi" | "seedance";
export const MODELS: { id: ModelId; label: string; per: number }[] = [
  { id: "magi", label: "Magi 2.0 · 1080p", per: 30 },
  { id: "seedance", label: "Seedance 2.5 · 720p", per: 15 },
];

export const FREQUENCIES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]; // posts a week; 14 = 2 a day, the most the plan allows
export type Allot = { type: ContentType; model: ModelId; length: number; perWeek: number };
export const DEFAULT_ALLOT: Allot = { type: "higgsfield", model: "magi", length: 30, perWeek: POSTS_PER_WEEK };

/** Saved in Settings.planner. Keys of `allot`: group id. */
export type PlannerConfig = { rate: number; seedanceRate: number; folderIds: string[]; allot: Record<string, Allot> };

export function cleanPlanner(raw: unknown): PlannerConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const credits = (v: unknown, fallback: number) => {
    const n = Number(v);
    return v !== undefined && v !== null && v !== "" && Number.isFinite(n) && n >= 0 && n <= 10000 ? Math.round(n) : fallback;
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
  return {
    rate: credits(r.rate, DEFAULT_RATE),
    seedanceRate: credits(r.seedanceRate, DEFAULT_SEEDANCE_RATE),
    folderIds: Array.isArray(r.folderIds) ? r.folderIds.filter((x): x is string => typeof x === "string").slice(0, 50) : [],
    allot,
  };
}

export function creditsPerVideo(a: Pick<Allot, "type" | "length" | "model">, cfg: Pick<PlannerConfig, "rate" | "seedanceRate">) {
  if (a.type !== "higgsfield") return 0;
  const seed = a.model === "seedance";
  return Math.round(((seed ? cfg.seedanceRate : cfg.rate) * a.length) / (seed ? 15 : 30));
}

/* ---------- weekly schedule ---------- */

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** How much of the week's posting lands on each day: Fri-Sun heaviest, Monday lightest. */
export const DAY_WEIGHT = [0.55, 0.8, 0.9, 1, 1.5, 1.65, 1.6];
export const FIRST_MIN = 16 * 60; // 16:00
export const LAST_MIN = 23 * 60; // 23:00
export const STEP_MIN = 30;
const SLOTS = (LAST_MIN - FIRST_MIN) / STEP_MIN + 1; // 15 slots, 16:00..23:00
const PRIME = (s: number) => s >= 4 && s <= 11; // 18:00-21:30 cost nothing extra
const MAX_PER_DAY = 2;
const MIN_APART = 6; // two posts on one day sit at least 3 h apart

export type PlanPost = { key: string; day: number; minute: number };

/**
 * Deterministic week plan: every key gets its posts a week (7 by default), at most 2 per day (so at
 * 7 a week never more than 3 empty days in a row), spread so the whole set follows DAY_WEIGHT, at
 * 16:00-23:00 with the fewest posts sharing a time slot.
 */
export function schedule(keys: string[], perWeek: number | ((key: string) => number) = POSTS_PER_WEEK): PlanPost[] {
  if (!keys.length) return [];
  const want = keys.map((k) => Math.max(0, Math.min(14, Math.round(typeof perWeek === "number" ? perWeek : perWeek(k)))));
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
      for (let k = 0; k < 7; k++) {
        const d = (k + i + p) % 7; // rotate the tie-break so accounts don't all pick the same day
        if (count[d] >= MAX_PER_DAY) continue;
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
