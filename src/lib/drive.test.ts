import test from "node:test";
import assert from "node:assert/strict";
import { folderIdOf, parseFolder, refusal } from "./drive.ts";
import { lateSlot, parseEvery, parseStart, slots } from "./driveSlots.ts";

const ID = "1ZXEhzbLRLU1giKKRJkjm8N04cO_JoYE2";

test("folder links", () => {
  for (const l of [`https://drive.google.com/drive/folders/${ID}?usp=sharing`, `https://drive.google.com/drive/u/1/folders/${ID}`, `https://drive.google.com/open?id=${ID}`]) assert.equal(folderIdOf(l), ID);
  assert.equal(folderIdOf(`https://drive.google.com/file/d/${ID}/view`), null);
  assert.equal(folderIdOf(`https://example.com/drive/folders/${ID}`), null);
});

test("folder page: videos in name order, the rest named", () => {
  const row = (href: string, name: string) => `<div class="flip-entry"><a href="${href}" target="_blank"><div class="flip-entry-icon"><img src="x"/></div><div class="flip-entry-title">${name}</div></a></div>`;
  const f = (n: number, name: string) => row(`https://drive.google.com/file/d/file${String(n).padStart(24, "0")}/view?usp=drive_web`, name);
  const r = parseFolder(`<html><head><title>Reels &amp; more</title></head><body>${f(1, "reel 10.mp4")}${f(2, "reel 2.MOV")}${f(3, "Tom &amp; Jerry&#39;s.mp4")}${f(4, "cover.jpg")}${row(`https://drive.google.com/drive/folders/${ID}`, "old")}${row(`https://docs.google.com/document/d/${ID}x/edit`, "notes")}${f(1, "reel 10.mp4")}</body></html>`);
  assert.equal(r.name, "Reels & more");
  assert.deepEqual(r.videos.map((v) => v.name), ["reel 2.MOV", "reel 10.mp4", "Tom & Jerry's.mp4"]);
  assert.deepEqual([r.other, r.folders], [["cover.jpg", "notes"], ["old"]]);
});

test("why Google gave a page instead of the file", () => {
  assert.match(refusal("Sorry, the owner hasn&#39;t given you permission to download this file."), /allow downloads/);
  assert.match(refusal("Too many users have viewed or downloaded this file recently"), /tomorrow/);
  assert.match(refusal(""), /shared/);
});

test("interval", () => {
  assert.deepEqual(["5h", "5 hours", "5", "90m", "1d"].map(parseEvery), [300, 300, 300, 90, 1440]);
  for (const bad of ["", "often", "5m", "0", "-5h", "30d"]) assert.throws(() => parseEvery(bad));
});

test("start in Italian time", () => {
  const now = new Date("2026-12-24T10:10:00Z");
  assert.equal(parseStart("", "Europe/Rome", now).toISOString(), "2026-12-24T12:00:00.000Z");
  assert.equal(parseStart("2026-12-24 18:00", "Europe/Rome", now).toISOString(), "2026-12-24T17:00:00.000Z");
  for (const bad of ["2026-12-24 11:20", "2026-02-30 10:00", "tomorrow"]) assert.throws(() => parseStart(bad, "Europe/Rome", now));
});

test("50 reels every five hours", () => {
  const s = slots(new Date("2026-12-24T17:00:00Z"), 300, 50);
  assert.equal(s.length, 50);
  assert.equal(s[49].toISOString(), "2027-01-03T22:00:00.000Z");
  assert.equal(lateSlot(s[49], 300, new Date("2026-12-25T00:00:00Z")).toISOString(), "2027-01-04T03:00:00.000Z");
  assert.ok(lateSlot(s[0], 300, new Date("2027-01-01T00:00:00Z")) > new Date("2027-01-01T00:00:00Z"));
});
