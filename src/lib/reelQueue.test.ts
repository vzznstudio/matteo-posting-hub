import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQueue, profileTags, type QueueAssignment, type QueueInput, type QueuePost, type QueueRef } from "./reelQueue.ts";

const d = (s: string) => new Date(`2026-12-${s}:00Z`);
const ref = (num: number, over: Partial<QueueRef> = {}): QueueRef => ({ id: `r${num}`, num, niche: "drama", url: "", handle: null, views: 1000 - num, score: 60, summary: "", thumbUrl: null, status: "selected", ...over });
const asg = (groupId: string, n: number, status: string, over: Partial<QueueAssignment> = {}): QueueAssignment => ({ groupId, referenceId: `r${n}`, referenceGroup: "drama", status, slotAt: null, jobId: null, postId: null, rolled: 0, createdAt: d("01T00:00"), ...over });
const post = (id: string, at: string, status: string, target: string, enabled = true): [string, QueuePost] => [id, { id, status, enabled, scheduledAt: d(at), targets: [{ platform: "instagram", enabled: true, status: target, url: null, postedAt: target === "published" ? d(at) : null }] }];
const group = (id: string, name: string, over = {}) => ({ id, name, planned: true, on: true, mix: [{ rg: "drama", weight: 100 }], openSlots: 0, ...over });
const run = (over: Partial<QueueInput>) => buildQueue({
  refs: [], groups: [group("n", "Nathan Blake"), group("d", "Dreamtree Drama")], assignments: [], posts: new Map(), jobs: new Map(), bad: new Set(), start: d("20T23:00"), end: d("27T23:00"), ...over,
}, ["drama"])[0];

test("a reel posted on one profile and waiting on the other is in this week, green and red", () => {
  const q = run({ refs: [ref(1)], assignments: [asg("n", 1, "made", { postId: "p", slotAt: d("21T16:30") }), asg("d", 1, "queued")], posts: new Map([post("p", "21T16:30", "published", "published")]) });
  assert.equal(q.cards[0].section, "week");
  assert.deepEqual(q.cards[0].profiles.map((p) => p.state), ["posted", "queued"]);
  assert.equal(q.pending, 1);
});

test("posted everywhere before this week: nothing left to post, not pending", () => {
  const q = run({ refs: [ref(1)], assignments: [asg("n", 1, "made", { postId: "p" }), asg("d", 1, "made", { postId: "p" })], posts: new Map([post("p", "15T16:30", "published", "published")]) });
  assert.equal(q.cards[0].section, "done");
  assert.equal(q.pending, 0);
});

test("waiting reels follow the queue order: rolled over, then score, then views; numbering continues after this week", () => {
  const q = run({
    refs: [ref(1), ref(2, { score: 90 }), ref(3), ref(4)],
    assignments: [asg("d", 1, "queued"), asg("d", 2, "queued"), asg("d", 3, "queued", { rolled: 1 }), asg("d", 4, "planned", { slotAt: d("23T15:00"), jobId: "j" })],
    groups: [group("d", "Dreamtree Drama", { openSlots: 6 })], jobs: new Map([["j", "running"]]),
  });
  assert.deepEqual(q.cards.map((c) => [c.num, c.seq, c.section]), [[4, 1, "week"], [3, 2, "waiting"], [2, 3, "waiting"], [1, 4, "waiting"]]);
  assert.deepEqual(q.week, [{ groupId: "d", name: "Dreamtree Drama", posted: 0, coming: 1, open: 6, shared: false }]);
});

test("switched off, out of the plan, unusable or failed is never shown as still to post", () => {
  const one = (g: object, over: Partial<QueueInput> = {}) => run({ refs: [ref(1)], groups: [group("d", "Drama", g)], assignments: [asg("d", 1, "queued")], ...over }).cards[0];
  assert.equal(one({ on: false }).profiles[0].state, "off");
  assert.equal(one({ planned: false }).profiles[0].state, "off");
  assert.equal(one({}, { bad: new Set(["r1"]) }).profiles[0].state, "failed");
  assert.equal(one({}, { assignments: [asg("d", 1, "skipped")] }).section, "done");
  assert.equal(one({}, { assignments: [asg("d", 1, "made", { postId: "gone" })] }).profiles[0].state, "failed");
});

test("a reel made by hand shows only the profiles it was made for", () => {
  const q = run({ refs: [ref(1, { status: "approved" })], assignments: [asg("n", 1, "made", { postId: "p" })], posts: new Map([post("p", "23T16:30", "scheduled", "scheduled")]) });
  assert.deepEqual(q.cards[0].profiles.map((p) => [p.name, p.state]), [["Nathan Blake", "scheduled"]]);
});

test("a profile that shares its week between groups gets its share of the open slots", () => {
  const q = run({ groups: [group("s", "Stella", { openSlots: 4, mix: [{ rg: "drama", weight: 50 }, { rg: "x", weight: 50 }] })] });
  assert.deepEqual([q.week[0].open, q.week[0].shared], [2, true]);
});

test("profile tags are two letters and never the same", () => {
  assert.deepEqual(Object.values(profileTags([{ id: "1", name: "Nathan Blake" }, { id: "2", name: "Dreamtree Drama" }])), ["NB", "DD"]);
  const t = Object.values(profileTags(["Stella Bennett", "Sophie Benette", "Kevin Blake", "Nonna Pina", "UncleMickey", "Dreamtree.stories", "Dreamtree Tales"].map((name, i) => ({ id: String(i), name }))));
  assert.deepEqual(t, ["ST", "SO", "KB", "NP", "UM", "DS", "DT"]);
});

test("postedAt is the latest post, and a posted reel stays listed after its week even when made by hand", () => {
  const q = run({
    refs: [ref(1), ref(2, { status: "approved" }), ref(3)],
    assignments: [asg("n", 1, "made", { postId: "a" }), asg("d", 1, "made", { postId: "b" }), asg("n", 2, "made", { postId: "a" }), asg("n", 3, "queued"), asg("d", 3, "queued")],
    posts: new Map([post("a", "15T16:30", "published", "published"), post("b", "17T16:30", "published", "published")]),
  });
  assert.deepEqual(q.cards.map((c) => [c.num, c.postedAt]), [[3, null], [1, d("17T16:30").toISOString()], [2, d("15T16:30").toISOString()]]);
});
