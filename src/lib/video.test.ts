import { test } from "node:test";
import assert from "node:assert/strict";
import { bakeArgs, cleanSegments, editGraph, fitsStory, storyArgs } from "./video.ts";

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

test("bakeArgs mixes the looped sound with the original audio, or uses the sound alone", () => {
  const mix = bakeArgs("in.mov", "s.m4a", "out.mp4", { music: 0.5, original: 1, hasAudio: true, h264: false }).join(" ");
  assert.match(mix, /-stream_loop -1 -i s\.m4a/);
  assert.match(mix, /\[0:a\]volume=1\.00\[va\];\[1:a\]volume=0\.50\[ma\];\[va\]\[ma\]amix=inputs=2:duration=first:normalize=0\[a\]/);
  assert.match(mix, /-c:v libx264/);
  assert.match(mix, /-shortest/);
  assert.match(mix, /-c:a aac -b:a 192k -ar 48000 -ac 2/); // TikTok: AAC stereo, 44.1/48 kHz, 128k+
  const alone = bakeArgs("in.mp4", "s.m4a", "out.mp4", { music: 1, original: 0, hasAudio: true, h264: true }).join(" ");
  assert.match(alone, /-filter_complex \[1:a\]volume=1\.00\[a\] /);
  assert.match(alone, /-c:v copy/);
  assert.equal(bakeArgs("v.mp4", "s", "o", { music: 1, original: 1, hasAudio: false, h264: true }).join(" ").includes("[0:a]"), false);
});

test("fitsStory: upright 9:16, up to a minute and 100 MB, goes up unchanged", () => {
  const p = { width: 1080, height: 1920, duration: 30 };
  assert.ok(fitsStory(p, 5e6));
  assert.ok(!fitsStory({ ...p, duration: 75 }, 5e6));
  assert.ok(!fitsStory({ ...p, height: 1350 }, 5e6));
  assert.ok(!fitsStory(p, 2e8));
  assert.ok(!fitsStory({ ...p, duration: null }, 5e6));
});

test("storyArgs: pictures give one frame, videos stop before a minute and keep their sound", () => {
  const pic = storyArgs("a.png", "b.jpg", { video: false, hasAudio: false });
  assert.ok(pic.includes("-frames:v") && !pic.includes("-t"));
  const vid = storyArgs("a.mp4", "b.mp4", { video: true, hasAudio: true });
  assert.equal(vid[vid.indexOf("-t") + 1], "59.5");
  assert.ok(vid.includes("0:a:0"));
  assert.ok(!storyArgs("a.mp4", "b.mp4", { video: true, hasAudio: false }).includes("0:a:0"));
});
