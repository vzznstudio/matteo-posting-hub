// Daily carousels: settings and times. Pure functions, shared by server, page and tests.
import { localDate, localToUtc } from "./pipeline.ts";

export type CarouselConfig = {
  on: boolean; // make and post carousels every day
  review: boolean; // a finished carousel waits for a yes on the Carousels page
  perDay: number; // ideas a day; each one posts in English and in Italian
  first: number; // minutes after midnight (hub time zone) of the day's first and last English post
  last: number;
  gapMin: number; // the Italian one goes out this many minutes after the English
  enGroupId: string | null;
  itGroupId: string | null;
};
export const DEFAULT_CAROUSELS: CarouselConfig = { on: false, review: true, perDay: 6, first: 9 * 60, last: 21 * 60 + 30, gapMin: 10, enGroupId: null, itGroupId: null };
export const MAX_PER_DAY = 8;
export const EVENING = 20 * 60; // from 20:00 the next day's carousels are made
export const LEAD_H = 4; // a carousel planned for today needs this long to be made
export const MIN_SLIDES = 8;
/** At least one of these photos of Matteo's real face goes with every picture; without one the model drifts away from his looks. */
export const FACE_REFS = ["face_front", "face_three_quarter", "face_smile"];

export function cleanCarousels(raw: unknown): CarouselConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, d = DEFAULT_CAROUSELS;
  const int = (v: unknown, lo: number, hi: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : or);
  const id = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 60) : null);
  const first = int(r.first, 0, 22 * 60, d.first);
  return {
    on: r.on === true, review: r.review !== false, perDay: int(r.perDay, 1, MAX_PER_DAY, d.perDay),
    first, last: Math.max(first, int(r.last, 0, 23 * 60, d.last)), gapMin: int(r.gapMin, 5, 55, d.gapMin), enGroupId: id(r.enGroupId), itGroupId: id(r.itGroupId),
  };
}

/** The day's English post times, evenly spread between first and last, on five-minute marks. */
export function dayMinutes(c: Pick<CarouselConfig, "perDay" | "first" | "last">) {
  if (c.perDay === 1) return [c.first];
  return Array.from({ length: c.perDay }, (_, i) => Math.round((c.first + ((c.last - c.first) * i) / (c.perDay - 1)) / 5) * 5);
}

/** Which day to fill now, and its times: tomorrow from 20:00, before that what is left of today. */
export function daySlots(c: CarouselConfig, now: Date, tz: string) {
  const l = localDate(now, tz), evening = l.minute >= EVENING;
  const t = evening ? localDate(localToUtc(l.y, l.m, l.d + 1, 12 * 60, tz), tz) : l;
  const day = `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
  const slots = dayMinutes(c).map((m, n) => ({ n, at: localToUtc(t.y, t.m, t.d, m, tz) })).filter((s) => s.at.getTime() >= now.getTime() + LEAD_H * 3600_000);
  return { day, slots };
}

/** A carousel approved after its time takes the next daily time no other one has, at least 15 minutes away. */
export function nextFree(c: CarouselConfig, wanted: Date, taken: Date[], now: Date, tz: string) {
  const soon = now.getTime() + 15 * 60_000, used = new Set(taken.map((t) => t.getTime()));
  if (wanted.getTime() >= soon && !used.has(wanted.getTime())) return wanted;
  const l = localDate(now, tz);
  for (let d = 0; d < 60; d++) {
    for (const m of dayMinutes(c)) {
      const at = localToUtc(l.y, l.m, l.d + d, m, tz);
      if (at.getTime() >= soon && !used.has(at.getTime())) return at;
    }
  }
  return new Date(soon);
}

export type CarouselResult = {
  topic: string; format: string; coverStyle: string; hookEn: string; hookIt: string; titleEn: string; titleIt: string; captionEn: string; captionIt: string;
  slidesEn: string[]; slidesIt: string[]; inspiredBy: unknown[]; claims: unknown[]; images: { file: string; refs: string[] }[];
};

/** What Claude sent, checked: throws with the reason when the carousel can't be posted as it is. */
export function checkResult(b: Record<string, unknown>, maxSlides: number): CarouselResult {
  const text = (k: string, max: number, need = true) => {
    const v = typeof b[k] === "string" ? (b[k] as string).trim() : "";
    if (need && !v) throw new Error(`${k} is missing`);
    if (v.length > max) throw new Error(`${k} is longer than ${max} characters`);
    return v;
  };
  const list = (k: string) => (Array.isArray(b[k]) ? (b[k] as unknown[]) : []);
  const ids = (k: string) => list(k).filter((x): x is string => typeof x === "string");
  const slidesEn = ids("slidesEn"), slidesIt = ids("slidesIt");
  if (slidesEn.length !== slidesIt.length) throw new Error("English and Italian need the same number of slides");
  if (slidesEn.length < MIN_SLIDES || slidesEn.length > maxSlides) throw new Error(`A carousel has ${MIN_SLIDES} to ${maxSlides} slides, not ${slidesEn.length}`);
  const images = list("images").map((x) => { const i = (x ?? {}) as { file?: unknown; refs?: unknown }; return { file: String(i.file ?? ""), refs: Array.isArray(i.refs) ? i.refs.map(String) : [] }; });
  if (!images.length) throw new Error("images is missing: list every picture with the character photos it was made with");
  const bare = images.filter((i) => !i.refs.some((r) => FACE_REFS.some((f) => r.includes(f))));
  if (bare.length) throw new Error(`Made without a photo of Matteo's face: ${bare.map((i) => i.file).join(", ")}. Make them again with one attached`);
  return {
    topic: text("topic", 300), format: text("format", 60), coverStyle: text("coverStyle", 120, false), hookEn: text("hookEn", 300), hookIt: text("hookIt", 300),
    titleEn: text("titleEn", 90), titleIt: text("titleIt", 90), captionEn: text("captionEn", 2200), captionIt: text("captionIt", 2200),
    slidesEn, slidesIt, inspiredBy: list("inspiredBy").slice(0, 10), claims: list("claims").slice(0, 60), images: images.slice(0, 60),
  };
}
