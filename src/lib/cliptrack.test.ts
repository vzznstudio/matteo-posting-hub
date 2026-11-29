import { test } from "node:test";
import assert from "node:assert/strict";
import { closeGaps, splitAt, toSegments, validPlacement, type ClipAction } from "./cliptrack.ts";

const clip = (id: string, start: number, end: number, src: number): ClipAction => ({ id, start, end, src, effectId: "video" });

test("splitAt cuts at the playhead, keeping source times continuous", () => {
  const out = splitAt([clip("a", 2, 12, 5)], 6, () => "b")!;
  assert.deepEqual(out.map((x) => [x.id, x.start, x.end, x.src]), [["a", 2, 6, 5], ["b", 6, 12, 9]]);
  assert.equal(splitAt([clip("a", 2, 12, 5)], 1, () => "b"), null); // not on a clip
  assert.equal(splitAt([clip("a", 2, 12, 5)], 2.1, () => "b"), null); // sliver
});

test("toSegments emits gaps between clips and before the first", () => {
  const segs = toSegments([clip("b", 8, 10, 20), clip("a", 1, 4, 0)]);
  assert.deepEqual(segs, [{ gap: 1 }, { start: 0, end: 3 }, { gap: 4 }, { start: 20, end: 22 }]);
});

test("closeGaps ripples clips together in order", () => {
  const out = closeGaps([clip("b", 8, 10, 20), clip("a", 1, 4, 0)]);
  assert.deepEqual(out.map((x) => [x.id, x.start, x.end]), [["a", 0, 3], ["b", 3, 5]]);
});

test("validPlacement blocks overlaps and reaching past the source", () => {
  const xs = [clip("a", 0, 4, 0), clip("b", 6, 9, 10)];
  assert.equal(validPlacement(xs, "b", 5, 8, 10, 30), true);
  assert.equal(validPlacement(xs, "b", 3, 6, 10, 30), false); // overlaps a
  assert.equal(validPlacement(xs, "b", 6, 9, 28, 30), false); // past the end of the file
  assert.equal(validPlacement(xs, "b", 6, 9, -1, 30), false); // before its start
});
