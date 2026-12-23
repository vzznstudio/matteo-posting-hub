import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPlanner, creditsPerVideo, DEFAULT_ALLOT, DEFAULT_RATES, expectedCredits, FIRST_MIN, folderRank, LAST_MIN, postsOn, realCosts, schedule, toCsv } from "./planner.ts";

test("credits: per-15 s rate scaled by length, nothing off Higgsfield", () => {
  const r = DEFAULT_RATES;
  assert.equal(creditsPerVideo({ type: "higgsfield", model: "muse", length: 30 }, r), 30);
  assert.equal(creditsPerVideo({ type: "higgsfield", model: "magi", length: 30 }, r), 75);
  assert.equal(creditsPerVideo({ type: "higgsfield", model: "magi", length: 60 }, r), 150);
  assert.equal(creditsPerVideo({ type: "higgsfield", model: "seedance", length: 30 }, r), 210);
  assert.equal(creditsPerVideo({ type: "higgsfield", model: "s20_720", length: 40 }, r), 180);
  assert.equal(creditsPerVideo({ type: "claude", model: "s25_1080", length: 60 }, r), 0);
});

test("cleanPlanner drops bad values and reads the old rate fields", () => {
  const c = cleanPlanner({ rates: { magi: "x" }, folderIds: ["a", 3], allot: { k: { type: "nope", model: "veo", length: 45 } } });
  assert.deepEqual(c, { rates: DEFAULT_RATES, folderIds: ["a"], allot: { k: { type: "higgsfield", model: "muse", length: 30, perWeek: 7 } }, priority: [], onlyDays: {} });
  const old = cleanPlanner({ rate: 80, seedanceRate: 90 }).rates;
  assert.deepEqual([old.magi, old.seedance, old.s25_480], [40, 90, 45]);
  assert.equal(cleanPlanner({ rate: 80, rates: { magi: 30 } }).rates.magi, 30);
  assert.equal(cleanPlanner({ allot: { k: { model: "s20_1080" } } }).allot.k.model, "s20_1080");
});

test("schedule: 7 posts each, max 2 a day, gaps of 3 days at most, 16:00-18:00, weekend heavy", () => {
  const keys = Array.from({ length: 36 }, (_, i) => `a${i}`);
  const plan = schedule(keys);
  assert.equal(plan.length, 36 * 7);
  const perDay = Array(7).fill(0);
  for (const k of keys) {
    const mine = plan.filter((p) => p.key === k);
    assert.equal(mine.length, 7);
    const days = Array(7).fill(0);
    mine.forEach((p) => days[p.day]++);
    assert.ok(days.every((c) => c <= 2));
    let run = 0, worst = 0; // circular run of empty days
    for (let d = 0; d < 14; d++) { run = days[d % 7] ? 0 : run + 1; worst = Math.max(worst, run); }
    assert.ok(worst <= 3, `${k} has a ${worst}-day gap`);
    for (const p of mine) for (const q of mine) if (p !== q && p.day === q.day) assert.ok(Math.abs(p.minute - q.minute) >= 60);
  }
  plan.forEach((p) => { perDay[p.day]++; assert.ok(p.minute >= FIRST_MIN && p.minute <= LAST_MIN); });
  assert.equal(perDay[0], keys.length, "Monday: exactly one post per key");
  assert.ok(perDay[5] > perDay[3] && perDay[4] > perDay[1], "weekend heavier than midweek");
  assert.deepEqual(schedule(keys), plan, "deterministic");
});

test("toCsv quotes only when needed", () => {
  assert.equal(toCsv([["a", 1], ['Nonna "Pina"', "x,y"]]), 'a,1\r\n"Nonna ""Pina""","x,y"\r\n');
});

test("schedule: per-key frequency, fewer posts land on the best days", () => {
  const plan = schedule(["a", "b", "c"], (k) => ({ a: 5, b: 3, c: 14 })[k]!);
  const n = (k: string) => plan.filter((p) => p.key === k).length;
  assert.deepEqual([n("a"), n("b"), n("c")], [5, 3, 13]); // 13 at most: one on Monday, two on each other day
  const b = plan.filter((p) => p.key === "b");
  assert.ok(b.filter((p) => p.day === 0).length === 1 && b.filter((p) => p.day >= 4).length >= 1, "one on Monday, the rest mostly Fri-Sun");
  assert.equal(cleanPlanner({ allot: { g: { type: "manual", length: 40, perWeek: 99 } } }).allot.g.perWeek, 7);
  assert.equal(cleanPlanner({ allot: { g: { perWeek: 0 } } }).allot.g.perWeek, 0);
  assert.equal(schedule(["a", "b"], (k) => (k === "a" ? 0 : 3)).filter((p) => p.key === "a").length, 0);
});

test("priority and days kept for some folders; empty means no change", () => {
  const c = cleanPlanner({ priority: ["toon", "drama", "toon", 4], onlyDays: { "2026-12-24": ["toon", "drama"], "2026-12-25": [], nope: ["toon"] } });
  assert.deepEqual([c.priority, c.onlyDays], [["toon", "drama"], { "2026-12-24": ["toon", "drama"] }]);
  assert.deepEqual(["toon", "drama", "people", null].map((f) => folderRank(c, f)), [0, 1, 2, 2]);
  assert.deepEqual([postsOn(c, "toon", "2026-12-24"), postsOn(c, "people", "2026-12-24"), postsOn(c, null, "2026-12-24"), postsOn(c, "people", "2026-12-25")], [true, false, false, true]);
  const none = cleanPlanner({});
  assert.ok(postsOn(none, null, "2026-12-24") && folderRank(none, "a") === folderRank(none, "b"));
});

test("expected credits: the real average from 3 finished videos on, for the present settings only", () => {
  const at = new Date("2026-12-20T00:00:00Z");
  const v = (groupId: string, credits: number, day = at) => ({ groupId, at: day, credits, seconds: credits / 2.5 });
  const a = DEFAULT_ALLOT, changed = { ...a, since: "2026-12-21T00:00:00.000Z" };
  const real = realCosts([v("x", 80), v("x", 90), v("x", 100), v("y", 100), v("y", 100)], {});
  assert.deepEqual(real.x, { credits: 90, seconds: 36, videos: 3 });
  assert.equal(expectedCredits(a, DEFAULT_RATES, real.x), 90);
  assert.equal(expectedCredits(a, DEFAULT_RATES, real.y), 30); // only two videos
  assert.equal(expectedCredits(changed, DEFAULT_RATES, real.x), 30); // settings changed since
  assert.deepEqual(realCosts([v("x", 80)], { x: changed }), {});
  assert.equal(expectedCredits({ ...a, type: "manual" }, DEFAULT_RATES, real.x), 0);
});
