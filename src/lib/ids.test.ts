import { test } from "node:test";
import assert from "node:assert/strict";
import { refId, postedId } from "./ids.ts";

test("reference and posted IDs", () => {
  assert.equal(refId(12), "ref0000012");
  assert.equal(
    postedId({ handle: "Dreamtree.Stories", name: "x", platform: "instagram" }, 42, 12, new Date("2026-12-13T13:15:00Z")),
    "dreamtree.stories.ig_42_ref0000012_20261213-1415",
  );
  assert.equal(postedId({ handle: null, name: "GTA Dreamin’", platform: "youtube" }, 1, null, new Date("2026-07-01T22:30:00Z")), "gtadreamin.yt_1_noref_20260702-0030");
});
