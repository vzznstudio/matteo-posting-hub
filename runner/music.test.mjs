import test from "node:test";
import assert from "node:assert/strict";
import { bestStart, BED_DB, choose, currentUses, fittingSets, floorBelowVoice, songId, usable, withCredit } from "./music.mjs";

const library = { sets: [
  { set: "Gym hard", fits: "Male workout", choose_when: "Heavy sets. No one is speaking." },
  { set: "Funk bounce", fits: "Male workout, Female workout", choose_when: "Fast cuts. No one is speaking." },
  { set: "Upbeat workout", fits: "Female workout", choose_when: "Pilates." },
  { set: "Calm wellness", fits: "Wellness and diet", choose_when: "Tips with a voice." },
] };
const names = (s) => s.map((x) => x.set);

test("sets follow the niche, and leave out the no-speech ones under a voice", () => {
  assert.deepEqual(names(fittingSets(library, "male workout", "full")), ["Gym hard", "Funk bounce"]);
  assert.deepEqual(names(fittingSets(library, "female workout", "voice")), ["Upbeat workout"]);
  assert.deepEqual(names(fittingSets(library, "male workout", "voice")), ["Calm wellness"]);
});

test("only downloaded, credited, unblocked songs; no vocals under a voice", () => {
  const s = (o) => ({ set: "Gym hard", artist: "A", title: "T", path: "a.mp3", credit: "c", voice: "None", ...o });
  const list = [s(), s({ path: null }), s({ blocked: true }), s({ credit: "" }), s({ voice: "Some" }), s({ voice: "Not listed" }), s({ path: "gone.mp3" }), s({ set: "Other" })];
  const has = (p) => p !== "gone.mp3";
  assert.equal(usable(list, library.sets, "full", has).length, 3);
  assert.equal(usable(list, library.sets, "voice", has).length, 1);
});

test("every song plays once before one comes back", () => {
  const songs = ["a", "b", "c"].map((title) => ({ artist: "x", title, energy: 4 }));
  const uses = [];
  const order = [];
  for (let i = 0; i < 6; i++) {
    const s = choose(songs, uses, { groupId: "g", energy: 4 });
    order.push(s.title);
    uses.push({ state: "posted", jobId: String(i), groupId: "g", songId: songId(s), at: new Date(1e12 + i * 1000).toISOString() });
  }
  assert.deepEqual(order, ["a", "b", "c", "a", "b", "c"]);
  assert.equal(choose([], uses, { groupId: "g" }), null);
});

test("a job counts once, and an old pick that was never posted doesn't count", () => {
  const now = Date.parse("2026-12-23T00:00:00Z");
  const l = (jobId, state, at) => ({ jobId, state, at });
  const u = currentUses([l("1", "picked", "2026-12-22T00:00:00Z"), l("1", "posted", "2026-12-22T01:00:00Z"), l("2", "picked", "2026-12-10T00:00:00Z"), l("3", "picked", "2026-12-22T00:00:00Z")], now);
  assert.deepEqual(u.map((x) => x.jobId + x.state), ["1posted", "3picked"]);
});

test("the credit line reaches the caption once and survives the length limit", () => {
  assert.equal(withCredit("Leg day\n#gym\n", "Song by X"), "Leg day\n#gym\n\nSong by X");
  assert.equal(withCredit("Leg day\n\nSong by X", "Song by X"), "Leg day\n\nSong by X");
  assert.equal(withCredit("", "Song by X"), "Song by X");
  const long = withCredit("a".repeat(3000), "Song by X");
  assert.ok(long.length <= 2200 && long.endsWith("\n\nSong by X"));
});

test("starts on the drop; a short song starts at 0", () => {
  const db = [...Array(400).fill(-30), ...Array(800).fill(-10)];
  assert.equal(bestStart(db, 15, "full"), 20);
  assert.equal(bestStart(db.slice(0, 200), 15, "full"), 0);
});

test("a music bed fills the quiet moments of a voice", () => {
  const voice = (gap) => Array.from({ length: 400 }, (_, i) => (i % 10 < 3 ? gap : -18));
  assert.ok(floorBelowVoice(voice(-60)) < BED_DB);
  assert.ok(floorBelowVoice(voice(-38)) > BED_DB);
});
