import { test } from "node:test";
import assert from "node:assert/strict";
import { checkResult, cleanCarousels, dayMinutes, daySlots, nextFree } from "./carouselPlan.ts";

const TZ = "Europe/Rome", c = cleanCarousels({ on: true, perDay: 6 });

test("6 a day are spread evenly from 9:00 to 21:30", () => {
  assert.deepEqual(dayMinutes(c), [540, 690, 840, 990, 1140, 1290]);
  assert.deepEqual(dayMinutes({ ...c, perDay: 1 }), [540]);
  assert.equal(new Set(dayMinutes({ ...c, perDay: 8 })).size, 8);
});

test("settings: off and reviewed unless said otherwise, numbers kept in range", () => {
  assert.equal(cleanCarousels(null).on, false);
  assert.equal(cleanCarousels(null).review, true);
  assert.equal(cleanCarousels({ perDay: 40 }).perDay, 8);
  assert.equal(cleanCarousels({ first: 1200, last: 600 }).last, 1200);
});

test("from 20:00 it fills tomorrow, before that only the times still far enough away", () => {
  const evening = daySlots(c, new Date("2026-12-23T19:05:00Z"), TZ); // 20:05 in Rome
  assert.equal(evening.day, "2026-12-24");
  assert.equal(evening.slots.length, 6);
  assert.equal(evening.slots[0].at.toISOString(), "2026-12-24T08:00:00.000Z");
  const noon = daySlots(c, new Date("2026-12-23T11:00:00Z"), TZ); // 12:00 in Rome: 16:30, 19:00 and 21:30 are left
  assert.equal(noon.day, "2026-12-23");
  assert.deepEqual(noon.slots.map((s) => s.n), [3, 4, 5]);
  assert.equal(daySlots(c, new Date("2026-12-31T20:00:00Z"), TZ).day, "2027-01-01");
});

test("approved late: the next daily time nobody has", () => {
  const now = new Date("2026-12-24T12:00:00Z"); // 13:00
  const late = new Date("2026-12-24T08:00:00Z"), ahead = new Date("2026-12-24T18:00:00Z");
  assert.equal(nextFree(c, ahead, [], now, TZ), ahead);
  assert.equal(nextFree(c, late, [], now, TZ).toISOString(), "2026-12-24T13:00:00.000Z");
  assert.equal(nextFree(c, late, [new Date("2026-12-24T13:00:00Z"), new Date("2026-12-24T15:30:00Z")], now, TZ).toISOString(), "2026-12-24T18:00:00.000Z");
});

const slides = Array.from({ length: 8 }, (_, i) => `m${i}`);
const good = { topic: "t", format: "SWAP", hookEn: "h", hookIt: "h", titleEn: "t", titleIt: "t", captionEn: "c", captionIt: "c", slidesEn: slides, slidesIt: slides, images: [{ file: "a.png", refs: ["refs/face_front.jpg"] }] };

test("a picture made without Matteo's face photo is refused", () => {
  assert.equal(checkResult(good, 10).slidesEn.length, 8);
  assert.throws(() => checkResult({ ...good, images: [...good.images, { file: "food.png", refs: [] }] }, 10), /food\.png/);
  assert.throws(() => checkResult({ ...good, images: [{ file: "b.png", refs: ["body_side.jpg"] }] }, 10), /b\.png/);
  assert.throws(() => checkResult({ ...good, images: [] }, 10), /images is missing/);
});

test("both languages, 8 to 10 slides, with captions", () => {
  assert.throws(() => checkResult({ ...good, slidesIt: slides.slice(1) }, 10), /same number/);
  assert.throws(() => checkResult({ ...good, slidesEn: slides.slice(1), slidesIt: slides.slice(1) }, 10), /8 to 10/);
  assert.throws(() => checkResult({ ...good, captionIt: " " }, 10), /captionIt is missing/);
});

test("three a day unless the settings say otherwise", () => {
  assert.equal(cleanCarousels(null).perDay, 3);
  assert.deepEqual(dayMinutes(cleanCarousels(null)), [9 * 60, 15 * 60 + 15, 21 * 60 + 30]);
});
