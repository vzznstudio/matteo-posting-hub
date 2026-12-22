import { test } from "node:test";
import assert from "node:assert/strict";
import { supports, reassignSlots, aggregateStatus, isOffPanel, isSwitchedOff, musicApplies, SWITCHED_OFF } from "./rules.ts";

test("reel needs one video", () => {
  assert.equal(supports("tiktok", "reel", ["video/mp4"]).ok, true);
  assert.equal(supports("tiktok", "reel", ["image/jpeg"]).ok, false);
});
test("carousel rules per platform", () => {
  const mixed = ["image/jpeg", "video/mp4"];
  assert.equal(supports("instagram", "carousel", mixed).ok, true);
  assert.equal(supports("facebook", "carousel", mixed).ok, false);
  assert.equal(supports("tiktok", "carousel", ["image/png", "image/png"]).ok, true);
  assert.equal(supports("youtube", "carousel", ["image/png", "image/png"]).ok, false);
  assert.equal(supports("instagram", "carousel", ["image/png"]).ok, false);
});
test("music only on instagram reels", () => {
  assert.equal(musicApplies("instagram", "reel"), true);
  assert.equal(musicApplies("instagram", "carousel"), false);
  assert.equal(musicApplies("tiktok", "reel"), false);
});
test("reorder keeps slots, permutes posts", () => {
  const r = reassignSlots([{ id: "b", at: 200 }, { id: "a", at: 100 }]);
  assert.deepEqual(r, [{ id: "b", at: 100 }, { id: "a", at: 200 }]);
});
test("aggregate status", () => {
  assert.equal(aggregateStatus([{ enabled: true, status: "published" }, { enabled: true, status: "skipped" }], true), "published");
  assert.equal(aggregateStatus([{ enabled: true, status: "published" }, { enabled: true, status: "failed" }], true), "partial");
  assert.equal(aggregateStatus([{ enabled: true, status: "scheduled" }], false), "draft");
  assert.equal(aggregateStatus([{ enabled: true, status: "published" }, { enabled: true, status: "scheduled" }], true), "scheduled");
  assert.equal(aggregateStatus([{ enabled: true, status: "published" }, { enabled: true, status: "scheduled" }, { enabled: true, status: "failed" }], true), "partial");
});
test("only targets skipped by the account's switch can be sent later", () => {
  assert.equal(isSwitchedOff({ status: "skipped", error: SWITCHED_OFF }), true);
  assert.equal(isSwitchedOff({ status: "skipped", error: `${SWITCHED_OFF}. It had failed: x` }), true);
  assert.equal(isSwitchedOff({ status: "skipped", error: "YouTube only takes a single video (reel)" }), false);
  assert.equal(isSwitchedOff({ status: "failed", error: SWITCHED_OFF }), false);
});

import { profileLink } from "./types.ts";
test("profile links: direct when handle is usable, search otherwise", () => {
  assert.deepEqual(profileLink({ platform: "instagram", handle: "gtadreamin", name: "GTA", profileUrl: null }), { url: "https://www.instagram.com/gtadreamin/", direct: true });
  assert.equal(profileLink({ platform: "youtube", handle: "@dreamingta", name: "d", profileUrl: null }).url, "https://www.youtube.com/@dreamingta");
  assert.equal(profileLink({ platform: "tiktok", handle: "GTA Dreamin", name: "GTA Dreamin", profileUrl: null }).direct, false);
  assert.equal(profileLink({ platform: "facebook", handle: null, name: "GTA", profileUrl: null }).direct, false);
  assert.deepEqual(profileLink({ platform: "facebook", handle: null, name: "GTA", profileUrl: "https://facebook.com/x" }), { url: "https://facebook.com/x", direct: true });
});
test("GTA accounts belong to another system", () => {
  for (const a of [{ name: "GTA vibes", handle: "vibingta" }, { name: "Vibingta", handle: null }, { name: "surfing", handle: "surfingta7" }]) assert.equal(isOffPanel(a), true);
  for (const a of [{ name: "Dreamtree.stories", handle: "dreamtree.stories" }, { name: "Martin", handle: null }]) assert.equal(isOffPanel(a), false);
});
