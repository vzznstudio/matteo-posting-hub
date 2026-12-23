import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanShortId, isDo, isSee, matchProfile, parseTime, whyFixed } from "./managerRules.ts";

const TZ = "Europe/Rome", now = new Date("2026-12-23T09:00:00Z");

test("the lists are closed: nothing outside them, deletes and publish-now included", () => {
  for (const x of ["delete", "publish", "now", "settings", "retry-all", "autopilot", "__proto__", "constructor", ""]) { assert.equal(isDo(x), false); assert.equal(isSee(x), false); }
  assert.ok(isDo("retry") && isSee("today") && !isSee("retry") && !isDo("today"));
});

test("times are Italian, real, ahead and not too far", () => {
  assert.equal(parseTime("2026-12-24 17:30", TZ, now).toISOString(), "2026-12-24T16:30:00.000Z");
  for (const bad of ["", "tomorrow", "2026-12-24", "2026-13-01 10:00", "2027-02-30 10:00", "2026-12-24 25:00", "2026-12-23 10:05", "2026-12-22 10:00", "2027-06-01 10:00", "2026-12-24T17:30:00Z"]) assert.throws(() => parseTime(bad, TZ, now), bad);
  assert.throws(() => parseTime("2027-03-28 02:30", TZ, new Date("2027-03-20T00:00:00Z"))); // skipped by summer time
});

test("a profile is found by name, handle or a part only one has", () => {
  const all = [{ name: "Dreamtree Tales", handles: ["dreamtree.tales"] }, { name: "Dreamtree Drama", handles: ["dreamtree.drama"] }, { name: "Martin", handles: ["martin_pc"] }, { name: "Martin Two", handles: [] }];
  assert.equal(matchProfile("tales", all).name, "Dreamtree Tales");
  assert.equal(matchProfile("@dreamtree.drama", all).name, "Dreamtree Drama");
  assert.equal(matchProfile("martin", all).name, "Martin");
  assert.throws(() => matchProfile("dreamtree", all), /could be/);
  assert.throws(() => matchProfile("gta", all), /No profile/);
  assert.throws(() => matchProfile("", all));
});

test("only a post fully ahead can change", () => {
  const p = (min: number, enabled = true, status = "scheduled") => ({ enabled, scheduledAt: new Date(now.getTime() + min * 60_000), targets: [{ status }, { status: "scheduled" }] });
  assert.equal(whyFixed(p(30), now), null);
  assert.ok(whyFixed(p(2), now));
  assert.ok(whyFixed(p(30, true, "published"), now));
  assert.ok(whyFixed({ ...p(30), scheduledAt: null }, now));
  assert.equal(whyFixed(p(-60, false, "pending"), now), null); // paused past its time: it can be moved
});

test("ids are the short form `hub see` prints", () => {
  assert.equal(cleanShortId(" K3X9AB "), "k3x9ab");
  for (const bad of ["", "abc", "a%b_cd", "../../etc"]) assert.throws(() => cleanShortId(bad));
});
