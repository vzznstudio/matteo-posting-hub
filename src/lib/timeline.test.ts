import { test } from "node:test";
import assert from "node:assert/strict";
import { locate, splitAt, total, type Seg } from "./timeline.ts";

const segs: Seg[] = [{ id: "a", start: 10, end: 14 }, { id: "b", start: 0, end: 2 }];

test("locate maps edited time to source time across reordered segments", () => {
  assert.equal(total(segs), 6);
  assert.deepEqual(locate(segs, 1), { index: 0, src: 11, offset: 0 });
  assert.deepEqual(locate(segs, 5), { index: 1, src: 1, offset: 4 });
  assert.equal(locate(segs, 99).src, 2); // clamps to the end
});

test("splitAt cuts at the playhead and refuses slivers", () => {
  let n = 0;
  const out = splitAt(segs, 2, () => `n${n++}`);
  assert.deepEqual(out.map((s) => [s.start, s.end]), [[10, 12], [12, 14], [0, 2]]);
  assert.equal(splitAt(segs, 0.1, () => "x"), segs);
});
