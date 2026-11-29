import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSegments, editGraph } from "./video.ts";

test("cleanSegments clamps to the clip and drops slivers, keeping order", () => {
  const s = cleanSegments([{ start: 20, end: 99 }, { start: -3, end: 5 }, { start: 7, end: 7.1 }], 30);
  assert.deepEqual(s, [{ start: 20, end: 30 }, { start: 0, end: 5 }]);
  assert.deepEqual(cleanSegments("nope", 30), []);
});

test("editGraph joins segments with and without audio", () => {
  const g = editGraph([{ start: 1, end: 2 }, { start: 5, end: 6 }], true, 1.5);
  assert.match(g, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[vo\]\[ac\]/);
  assert.match(g, /\[ac\]volume=1\.50\[ao\]/);
  const silent = editGraph([{ start: 0, end: 3 }], false, 1);
  assert.ok(!silent.includes("[0:a]"));
  assert.match(silent, /\[v0\]concat=n=1:v=1:a=0\[vo\]$/);
});
