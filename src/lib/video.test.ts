import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSegments, editGraph } from "./video.ts";

test("cleanSegments clamps to the clip and drops slivers, keeping order", () => {
  const s = cleanSegments([{ start: 20, end: 99 }, { start: -3, end: 5 }, { start: 7, end: 7.1 }], 30);
  assert.deepEqual(s, [{ start: 20, end: 30 }, { start: 0, end: 5 }]);
  assert.deepEqual(cleanSegments("nope", 30), []);
});

test("editGraph renders gaps as black + silence in the same format", () => {
  const g = editGraph([{ start: 0, end: 2 }, { gap: 1.5 }], true, 1, { w: 720, h: 1280, fps: 30 });
  assert.ok(g.includes("color=c=black:s=720x1280:r=30:d=1.500"));
  assert.ok(g.includes("anullsrc=r=48000:cl=stereo,atrim=duration=1.500[a1]"));
  assert.ok(g.includes("[0:a]atrim=start=0.000:end=2.000,asetpts=PTS-STARTPTS,aformat=sample_rates=48000"));
  assert.deepEqual(cleanSegments([{ gap: 2 }, { gap: 0.1 }], 10), [{ gap: 2 }]);
});

test("editGraph joins segments with and without audio", () => {
  const g = editGraph([{ start: 1, end: 2 }, { start: 5, end: 6 }], true, 1.5);
  assert.match(g, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[vo\]\[ac\]/);
  assert.match(g, /\[ac\]volume=1\.50\[ao\]/);
  const silent = editGraph([{ start: 0, end: 3 }], false, 1);
  assert.ok(!silent.includes("[0:a]"));
  assert.match(silent, /\[v0\]concat=n=1:v=1:a=0\[vo\]$/);
});
