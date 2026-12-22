import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, isDue, median, type StatPost } from "./stats.ts";

const NOW = Date.parse("2026-12-22T21:30:00Z");
let n = 0;
const post = (profile: string, niche: string, views: number, days = 5, platform = "instagram"): StatPost => ({
  id: String(n++), platform, groupId: profile, profile, niche, refNum: 1, summary: "", thumbUrl: null, url: null,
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

test("when a post is read again", () => {
  const now = new Date(NOW), ago = (d: number) => new Date(NOW - d * 86400_000);
  assert.equal(isDue({ liveAt: ago(0.3), statsAt: null }, now), false);
  assert.equal(isDue({ liveAt: ago(1), statsAt: null }, now), true);
  assert.equal(isDue({ liveAt: ago(5), statsAt: ago(0.5) }, now), false);
  assert.equal(isDue({ liveAt: ago(5), statsAt: ago(1) }, now), true);
  assert.equal(isDue({ liveAt: ago(30), statsAt: ago(1) }, now), false);
  assert.equal(isDue({ liveAt: ago(90), statsAt: ago(7) }, now), true);
});
