import test from "node:test";
import assert from "node:assert/strict";
import { cleanHiggsfield, HF_FLOOR, pickHfAccount } from "./higgsfield.ts";

const now = new Date("2026-12-23T12:00:00Z");
const at = "2026-12-23T10:00:00Z";
const cfg = (one: number | null, two: number | null, second = true) =>
  cleanHiggsfield({ second, balances: { ...(one !== null && { 1: { credits: one, at } }), ...(two !== null && { 2: { credits: two, at } }) } });

test("nothing saved, or rubbish: one account", () => {
  assert.deepEqual(cleanHiggsfield(null), { second: false, floor: HF_FLOOR, balances: {} });
  assert.deepEqual(cleanHiggsfield({ second: "yes", floor: -1, balances: { 1: { credits: "x", at } } }), { second: false, floor: HF_FLOOR, balances: {} });
});

test("account 2 is never used while it is switched off", () => {
  assert.equal(pickHfAccount(cfg(0, 5000, false), now), 1);
});

test("account 1 until it is low, then account 2", () => {
  assert.equal(pickHfAccount(cfg(null, null), now), 1);
  assert.equal(pickHfAccount(cfg(HF_FLOOR, 5000), now), 1);
  assert.equal(pickHfAccount(cfg(HF_FLOOR - 1, 5000), now), 2);
  assert.equal(pickHfAccount(cfg(10, null), now), 2);
});

test("a dear video goes where there is enough for it; with too little on both, the fuller one", () => {
  assert.equal(pickHfAccount(cfg(200, 900), now, 300), 2);
  assert.equal(pickHfAccount(cfg(200, 100), now, 300), 1);
  assert.equal(pickHfAccount(cfg(20, 100), now), 2);
});

test("an old balance is not trusted: credits may have been bought", () => {
  const old = cleanHiggsfield({ second: true, balances: { 1: { credits: 5, at: "2026-12-22T10:00:00Z" }, 2: { credits: 900, at } } });
  assert.equal(pickHfAccount(old, now), 1);
});
