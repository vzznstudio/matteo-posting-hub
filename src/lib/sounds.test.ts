import { test } from "node:test";
import assert from "node:assert/strict";
import { isPreviewHost, namedFirst, volume } from "./sounds.ts";

test("clips come from Instagram's file servers only", () => {
  assert.ok(isPreviewHost("https://scontent-fra3-1.cdninstagram.com/o1/a.m4a?x=1") && isPreviewHost("https://video.fhan5-1.fna.fbcdn.net/a.mp4"));
  for (const bad of [undefined, "", "http://scontent.cdninstagram.com/a", "https://cdninstagram.com.evil.io/a", "https://evilfbcdn.net/a", "https://127.0.0.1/a", "file:///etc/passwd"]) assert.equal(isPreviewHost(bad), false);
});

test("sounds with a real name come before unnamed ones", () => {
  assert.deepEqual(namedFirst([{ title: "Original audio" }, { title: "Summer Place" }, { title: "Audio originale" }, { title: "Original Audio Remix" }]).map((t) => t.title), ["Summer Place", "Original Audio Remix", "Original audio", "Audio originale"]);
});

test("volumes are 0 to 100, with a default", () => {
  assert.equal(volume(undefined, 50), 50); assert.equal(volume("5", 50), 5); assert.equal(volume(0, 50), 0);
  for (const bad of ["loud", 101, -1]) assert.equal(volume(bad, 50), null);
});
