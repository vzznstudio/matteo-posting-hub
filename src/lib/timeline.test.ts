import { test } from "node:test";
import assert from "node:assert/strict";
import { locate, removeAt, splitAt, total, type Item } from "./timeline.ts";

let n = 0;
const id = () => `n${n++}`;
const items: Item[] = [{ id: "a", kind: "clip", start: 10, end: 14 }, { id: "b", kind: "clip", start: 0, end: 2 }];

test("locate maps edited time across reordered clips", () => {
  assert.equal(total(items), 6);
  assert.deepEqual(locate(items, 1), { index: 0, local: 1, offset: 0 });
  assert.deepEqual(locate(items, 5), { index: 1, local: 1, offset: 4 });
  assert.equal(locate(items, 99).local, 2);
});

test("splitAt cuts the clip under the playhead and refuses slivers", () => {
  const out = splitAt(items, 2, id);
  assert.deepEqual(out.map((x) => x.kind === "clip" && [x.start, x.end]), [[10, 12], [12, 14], [0, 2]]);
  assert.equal(splitAt(items, 0.1, id), items);
});

test("removeAt leaves a gap, merges neighbour gaps, and deleting a gap closes it", () => {
  const three = splitAt(items, 2, id); // 2s, 2s, 2s
  const g1 = removeAt(three, 1, id);
  assert.deepEqual(g1.map((x) => x.kind), ["clip", "gap", "clip"]);
  assert.equal(total(g1), 6);
  const g2 = removeAt(g1, 2, id); // clip next to the gap -> one merged gap
  assert.deepEqual(g2.map((x) => x.kind), ["clip", "gap"]);
  assert.equal(total(g2), 6);
  const closed = removeAt(g2, 1, id);
  assert.deepEqual(closed.map((x) => x.kind), ["clip"]);
  assert.equal(total(closed), 2);
});
