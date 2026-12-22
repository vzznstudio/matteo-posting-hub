import { test } from "node:test";
import assert from "node:assert/strict";
import { bestFirst, generationDue, poolDays, groupSlots, localDate, localToUtc, plannedGroupIds, researchDue, tzOffset, weekStart, autoPlace } from "./pipeline.ts";
import { cleanPlanner, schedule } from "./planner.ts";

const TZ = "Europe/Rome";
const iso = (d: Date) => d.toISOString();

test("time zone: Rome is +1 in winter, +2 in summer, and local times convert both ways", () => {
  assert.equal(tzOffset(new Date("2026-12-13T12:00:00Z"), TZ), 3600_000);
  assert.equal(tzOffset(new Date("2026-07-13T12:00:00Z"), TZ), 7200_000);
  assert.equal(iso(localToUtc(2026, 12, 14, 18 * 60, TZ)), "2026-12-14T17:00:00.000Z");
  assert.equal(iso(localToUtc(2026, 3, 29, 18 * 60, TZ)), "2026-03-29T16:00:00.000Z"); // DST starts that night
  const l = localDate(new Date("2026-12-13T23:30:00Z"), TZ); // 00:30 Monday in Rome
  assert.deepEqual([l.d, l.weekday, l.minute], [14, 0, 30]);
});

test("weeks start on Monday", () => {
  assert.deepEqual(weekStart(new Date("2026-12-13T10:00:00Z"), TZ), { y: 2026, m: 12, d: 7 }); // Sunday 13th -> Monday 7th
  assert.deepEqual(weekStart(new Date("2026-12-13T10:00:00Z"), TZ, 1), { y: 2026, m: 12, d: 14 });
});

test("generation day: Sun makes Mon+Tue, Tue makes Wed+Thu, Wed makes Fri+Sat, Thu makes Sun", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const madeOn = (day: number) => localDate(generationDue(localToUtc(2026, 12, 14 + day, 18 * 60, TZ), TZ, now), TZ);
  const expect = [13, 13, 15, 15, 16, 16, 17]; // Sun 13, Sun 13, Tue 15, Tue 15, Wed 16, Wed 16, Thu 17
  for (let day = 0; day < 7; day++) {
    const g = madeOn(day);
    assert.equal(g.d, expect[day], `post on day ${day}`);
    assert.equal(g.minute, 9 * 60);
  }
  // Approved late: due immediately.
  const late = new Date("2026-12-14T10:00:00Z");
  assert.equal(iso(generationDue(localToUtc(2026, 12, 14, 20 * 60, TZ), TZ, late)), iso(late));
});

test("planned groups: planned folders in folder order, no manual or paused groups", () => {
  const planner = cleanPlanner({ folderIds: ["f2", "f1"], allot: { m: { type: "manual", model: "magi", length: 30, perWeek: 7 }, z: { type: "higgsfield", model: "magi", length: 30, perWeek: 0 } } });
  const groups = [{ id: "a", folderId: "f2" }, { id: "b", folderId: "f1" }, { id: "m", folderId: "f1" }, { id: "z", folderId: "f1" }, { id: "x", folderId: "f3" }, { id: "c", folderId: "f1" }];
  assert.deepEqual(plannedGroupIds(groups, ["f1", "f2", "f3"], planner), ["b", "c", "a"]);
});

test("group slots: exactly the Posting plan's times, never sooner than 6 h, earliest first", () => {
  const planner = cleanPlanner({ allot: { g1: { type: "higgsfield", model: "magi", length: 30, perWeek: 3 } } });
  const now = new Date("2026-12-13T16:00:00Z"); // Sunday 17:00 in Rome
  const slots = groupSlots("g1", ["g1", "g2"], planner, TZ, now, 2);
  const plan = schedule(["g1", "g2"], (k) => (k === "g1" ? 3 : 7)).filter((p) => p.key === "g1");
  assert.deepEqual(slots.map((s) => { const l = localDate(s, TZ); return [l.weekday, l.minute]; }), plan.map((p) => [p.day, p.minute]));
  assert.equal(slots.length, 3, "3 a week; this week is over by Sunday 17:00 + 6 h, so only next week counts");
  assert.ok(slots.every((s) => s.getTime() >= now.getTime() + 6 * 3600_000));
  assert.ok(slots.every((s, i) => i === 0 || s >= slots[i - 1]));
  assert.equal(localDate(slots[0], TZ).d >= 14, true);
});

test("research is due Sunday 00:30", () => {
  const due = researchDue(new Date("2026-12-10T10:00:00Z"), TZ);
  const l = localDate(due, TZ);
  assert.deepEqual([l.d, l.weekday, l.minute], [13, 6, 30]);
});

test("reference accounts: @names, links and plain names, cleaned and deduplicated", async () => {
  const { parseHandles } = await import("./pipeline.ts");
  assert.deepEqual(parseHandles("@Big.Nutri, https://www.instagram.com/toon_drama/ toon_drama\nhttps://instagram.com/reel/ABC/ bad!name"),
    { handles: ["big.nutri", "toon_drama"], bad: ["https://instagram.com/reel/ABC/", "bad!name"] });
});

test("research rotation: never-researched accounts first, then the oldest", async () => {
  const { pickHandles } = await import("./pipeline.ts");
  const at = { a: "2026-12-10T00:00:00Z", b: "2026-12-01T00:00:00Z" };
  assert.deepEqual(pickHandles(["a", "b", "c", "d"], at, 3), ["c", "d", "b"]);
  assert.deepEqual(pickHandles(["a", "b"], {}, 5), ["a", "b"]);
});

test("shortcode from any reel link", async () => {
  const { shortcodeOf } = await import("./pipeline.ts");
  assert.equal(shortcodeOf("https://www.instagram.com/reel/DAbc123XyZ_/?igsh=xyz"), "DAbc123XyZ_");
  assert.equal(shortcodeOf("https://instagram.com/some.user/reel/C9x-1/"), "C9x-1");
  assert.equal(shortcodeOf("https://www.instagram.com/p/Bq2/"), "Bq2");
  assert.equal(shortcodeOf("https://www.instagram.com/some.user/"), null);
});

test("quotas: Stella 40/50/10 over 6 slots is 2/3/1, and fairness carries over weeks", async () => {
  const { quotas } = await import("./pipeline.ts");
  const mix = [{ rg: "nutrition", weight: 40, got: 0 }, { rg: "workout", weight: 50, got: 0 }, { rg: "podcast", weight: 10, got: 0 }];
  assert.deepEqual(quotas(6, mix, 0), { nutrition: 2, workout: 3, podcast: 1 });
  // after a week where podcast got its 1 (more than its 0.6 share), next week leans the other way
  const w2 = quotas(6, [{ rg: "nutrition", weight: 40, got: 2 }, { rg: "workout", weight: 50, got: 3 }, { rg: "podcast", weight: 10, got: 1 }], 6);
  assert.equal(w2.nutrition + w2.workout + w2.podcast, 6);
  assert.equal(w2.podcast, 0);
  assert.equal(w2.nutrition, 3); // 40% of 12 = 4.8, had 2 -> owed the most
  assert.deepEqual(quotas(5, [{ rg: "cartoons", weight: 100, got: 0 }], 0), { cartoons: 5 });
  assert.deepEqual(quotas(0, mix, 0), { nutrition: 0, workout: 0, podcast: 0 });
  assert.deepEqual(quotas(3, [{ rg: "a", weight: 0, got: 0 }], 0), { a: 0 });
});

test("interleave spreads groups through the week", async () => {
  const { interleave } = await import("./pipeline.ts");
  const out = interleave({ A: [1, 2, 3], B: [4, 5], C: [6] }).map((x) => x.group).join("");
  assert.equal(out.length, 6);
  assert.ok(!/AAA|BB/.test(out), out);
  assert.equal(out.split("").filter((c) => c === "A").length, 3);
});

test("bestFirst: story score, then views; no score sits in the middle", () => {
  const order = [{ id: "gag", score: 30, views: 9e7 }, { id: "big", views: 5e6 }, { id: "small", score: null, views: 1e6 }, { id: "cry", score: 90, views: 2e6 }].sort(bestFirst).map((r) => r.id);
  assert.deepEqual(order, ["cry", "big", "small", "gag"]);
});

test("poolDays: the page that runs out first decides", () => {
  assert.equal(poolDays([{ unused: 20, perWeek: 10 }, { unused: 5, perWeek: 5 }]), 7);
  assert.equal(poolDays([{ unused: 3, perWeek: 0 }]), Infinity);
});

test("autopilot queues finds with enough views and keeps the rest for later", () => {
  assert.equal(autoPlace({ niche: "drama", views: 1_000_000, score: 45 }), "selected");
  assert.equal(autoPlace({ niche: "drama", views: 999_999, score: 90 }), "later");
  assert.equal(autoPlace({ niche: "cartoons", views: 100_000, score: 40 }), "selected");
  assert.equal(autoPlace({ niche: "male workout", views: 50_000, score: null }), "selected");
  assert.equal(autoPlace({ niche: "drama", views: 10_000_000, score: 10 }), "later"); // an advert
  assert.equal(autoPlace({ niche: "drama", views: null }), "later");
});
