import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, countUploads, isDue, median, type StatPost } from "./stats.ts";

const NOW = Date.parse("2026-12-22T21:30:00Z");
let n = 0;
const post = (profile: string, niche: string, views: number, days = 5, platform = "instagram"): StatPost => ({
  id: String(n), postId: String(n++), source: "research", missing: null, platform, groupId: profile, profile, niche, refNum: 1, summary: "", thumbUrl: null, url: null,
  liveAt: new Date(NOW - days * 86400_000).toISOString(), readAt: new Date(NOW).toISOString(), views, gained: null, likes: 0, comments: 0, shares: 0, saves: 0,
});
const five = (p: string, t: string, views: number, platform?: string) => Array.from({ length: 5 }, () => post(p, t, views, 5, platform));

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([5, 1, 9]), 5);
  assert.equal(median([1, 2, 5, 100]), 4);
});

test("topics are judged against the typical post of the same platform", () => {
  const a = analyse([...five("Tales", "cartoons", 20000), ...five("Drama", "drama", 1500), ...five("Pina", "wellness", 120)]);
  assert.deepEqual(a.topics.map((t) => [t.name, t.verdict]), [["cartoons", "more"], ["drama", "steady"], ["wellness", "less"]]);
  // the pages say the same as their topics, so they aren't repeated
  assert.deepEqual(a.focus.more.map((l) => l.key), ["topic:instagram:cartoons"]);
  assert.deepEqual(a.focus.less.map((l) => l.key), ["topic:instagram:wellness"]);
});

test("one viral post doesn't make a page a winner", () => {
  const a = analyse([...five("A", "x", 1000), ...five("B", "y", 1000), post("A", "x", 4_000_000)]);
  assert.equal(a.pages.find((p) => p.name === "A")!.verdict, "steady");
  assert.equal(a.pages.find((p) => p.name === "A")!.best, 4_000_000);
});

test("young posts and small groups aren't judged", () => {
  const a = analyse([...five("A", "x", 1000), ...five("B", "y", 10).slice(1), post("B", "y", 1, 1)]);
  const b = a.pages.find((p) => p.name === "B")!;
  assert.equal(b.verdict, "early");
  assert.equal(b.counted, 4);
  assert.equal(b.posts, 5);
});

test("a page nobody is shown is named itself and doesn't pull its topic down", () => {
  const a = analyse([...five("Pina", "wellness", 2000, "youtube"), ...five("Sophie", "workout", 1400, "youtube"), ...five("Mickey", "wellness", 3, "youtube")]);
  assert.equal(a.topics.find((t) => t.name === "wellness")!.typical, 2000);
  assert.deepEqual(a.focus.less.map((l) => [l.name, l.verdict]), [["Mickey", "unseen"]]);
});

test("manual videos count for their page but have no topic", () => {
  const manual = five("A", "x", 5000).map((p): StatPost => ({ ...p, source: "manual", niche: null, refNum: null }));
  const a = analyse([...five("A", "x", 1000), ...manual, { ...manual[0], views: null, readAt: null, missing: "waiting" }]);
  assert.deepEqual(a.topics.map((t) => [t.name, t.uploaded]), [["x", 5]]);
  assert.deepEqual(a.pages.map((p) => [p.uploaded, p.posts]), [[11, 10]]);
});

test("a video on several platforms is one video", () => {
  const up = (postId: string, platform: string) => ({ postId, source: "manual" as const, platform });
  assert.deepEqual(countUploads([up("1", "instagram"), up("1", "youtube"), up("2", "instagram")]), { videos: 2, on: { instagram: 2, youtube: 1 } });
});

test("when a post is read again", () => {
  const now = new Date(NOW), ago = (d: number) => new Date(NOW - d * 86400_000), morning = new Date("2026-12-22T05:00:00Z");
  const due = (live: number, read: number | null) => isDue({ liveAt: ago(live), statsAt: read === null ? null : ago(read) }, now, morning);
  assert.equal(due(0.3, null), false);
  assert.equal(due(1, null), true);
  assert.equal(due(5, 0.5), false); // read this morning
  assert.equal(due(5, 0.8), true); // last read the evening before
  assert.equal(due(30, 1), false);
  assert.equal(due(30, 3), true);
  assert.equal(due(90, 5), false);
  assert.equal(due(90, 7), true);
});
