import { test } from "node:test";
import assert from "node:assert/strict";
import { findExtras, mondayOf } from "./extras.ts";
import { localToUtc } from "./pipeline.ts";

const tz = "Europe/Rome";
const at = (d: number, h: number, m = 0) => localToUtc(2026, 12, d, h * 60 + m, tz);
const plan = [{ key: "a", day: 2, minute: 970 }, { key: "a", day: 2, minute: 1030 }, { key: "b", day: 3, minute: 1050 }]; // Wed 16:10, 17:10; Thu 17:30
const now = at(23, 1);
const book = (id: string, groupId: string, t: Date, marked = false) => ({ id, groupId, at: t, marked });

test("extras: off the planned times is extra, on them is the planned post", () => {
  const x = findExtras([book("1", "a", at(23, 18, 30)), book("2", "a", at(23, 16, 10)), book("3", "b", at(24, 16)), book("4", "b", at(24, 17, 30))], plan, tz, now);
  assert.deepEqual(x, [
    { id: "1", key: "a", date: "2026-12-23", day: 2, minute: 1110 },
    { id: "3", key: "b", date: "2026-12-24", day: 3, minute: 960 },
  ]);
});

test("extras: a second post booked on the same planned time is extra", () => {
  assert.deepEqual(findExtras([book("1", "a", at(23, 16, 10)), book("2", "a", at(23, 16, 10))], plan, tz, now).map((e) => e.id), ["2"]);
});

test("extras: past days fill the day's planned posts first, marked posts stay extra", () => {
  const later = at(28, 12);
  const past = [book("1", "a", at(23, 18)), book("2", "a", at(23, 18, 10)), book("3", "a", at(23, 18, 20))];
  assert.deepEqual(findExtras(past, plan, tz, later).map((e) => e.id), ["3"]);
  assert.deepEqual(findExtras([book("1", "a", at(23, 16, 10), true)], plan, tz, later).map((e) => e.id), ["1"]);
});

test("mondayOf crosses a year end", () => {
  assert.equal(mondayOf("2027-01-02"), "2026-12-28");
  assert.equal(mondayOf("2026-12-21"), "2026-12-21");
});
