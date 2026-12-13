#!/usr/bin/env node
// Frames for remaking a reel, shot by shot. Needs ffmpeg.
//
//   node frames.mjs <video> --shots shots.json --out frames [--dense 4] [--width 540]
//       per shot: first, middle and last frame; with --dense N also N frames a second inside the shot,
//       so movement and direction show. Writes frames/index.json listing every file by shot.
//   node frames.mjs compare <original> <remake> --shots shots.json --out compare [--width 360]
//       per shot: original | remake side by side at the shot's start, middle and end (remake times
//       scaled to its length). For reviewing a render against the source.
//   node frames.mjs selftest
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };

/** The times to grab in one shot: start, middle, end (just inside the cuts), plus `dense` per second. */
export function shotTimes({ start, end }, dense = 0) {
  const pad = Math.min(0.06, (end - start) / 4);
  const t = new Set([start + pad, (start + end) / 2, end - pad].map((x) => +x.toFixed(2)));
  if (dense > 0) for (let x = start + 1 / dense; x < end - pad; x += 1 / dense) t.add(+x.toFixed(2));
  return [...t].sort((a, b) => a - b);
}

function duration(file) {
  const p = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  if (p.error) throw new Error("ffprobe not found: install ffmpeg");
  const d = parseFloat(p.stdout);
  if (!(d > 0)) throw new Error(`cannot read the length of ${file}`);
  return d;
}

function grab(file, t, out, width) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "3", out]);
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`ffmpeg could not grab ${t}s of ${file}`);
}

function readShots(file, total) {
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  const shots = Array.isArray(s) ? s : s.shots;
  if (!Array.isArray(shots) || !shots.length) throw new Error(`${file} has no shots`);
  return shots.map((x) => ({ n: x.n, start: Math.max(0, x.start), end: Math.min(total, x.end) }));
}

function frames(video) {
  const out = arg("out", "frames"), dense = Number(arg("dense", 0)) || 0, width = Number(arg("width", 540)) || 540;
  const total = duration(video);
  const shots = readShots(arg("shots", "shots.json"), total);
  fs.mkdirSync(out, { recursive: true });
  const index = [];
  for (const s of shots) {
    const files = shotTimes(s, dense).map((t) => {
      const f = `shot${String(s.n).padStart(2, "0")}_${t.toFixed(2)}s.jpg`;
      grab(video, t, path.join(out, f), width);
      return { t, file: f };
    });
    index.push({ shot: s.n, start: s.start, end: s.end, frames: files });
  }
  fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(index, null, 2));
  console.log(`${index.length} shots, ${index.reduce((a, s) => a + s.frames.length, 0)} frames -> ${out}/ (index.json lists them by shot)`);
}

function compare(original, remake) {
  const out = arg("out", "compare"), width = Number(arg("width", 360)) || 360;
  const a = duration(original), b = duration(remake);
  const shots = readShots(arg("shots", "shots.json"), a);
  fs.mkdirSync(out, { recursive: true });
  const tmp = path.join(out, "_tmp");
  fs.mkdirSync(tmp, { recursive: true });
  for (const s of shots) {
    for (const [i, t] of shotTimes(s).entries()) {
      const fa = path.join(tmp, "a.jpg"), fb = path.join(tmp, "b.jpg");
      grab(original, t, fa, width);
      grab(remake, Math.min(b - 0.05, (t * b) / a), fb, width);
      const f = path.join(out, `shot${String(s.n).padStart(2, "0")}_${["start", "mid", "end"][i] ?? i}.jpg`);
      const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", fa, "-i", fb, "-filter_complex", "[0][1]scale2ref=oh*mdar:ih[x][y];[x][y]hstack", "-q:v", "3", f]);
      if (r.status !== 0) throw new Error(`could not join frames for shot ${s.n}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`original | remake, ${shots.length} shots x start/mid/end -> ${out}/ (remake ${b.toFixed(1)} s vs original ${a.toFixed(1)} s)`);
}

function selftest() {
  assert.deepEqual(shotTimes({ start: 0, end: 2 }), [0.06, 1, 1.94]);
  assert.deepEqual(shotTimes({ start: 2, end: 4 }, 4), [2.06, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 3.94]);
  assert.equal(shotTimes({ start: 5, end: 5.2 }).length, 3); // a very short shot still gets three distinct times
  console.log("frames selftest ok");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a, b, c] = process.argv.slice(2);
  try {
    if (a === "selftest") selftest();
    else if (a === "compare" && b && c) compare(b, c);
    else if (a && !a.startsWith("--")) frames(a);
    else { console.error("usage: frames.mjs <video> --shots shots.json --out frames [--dense 4] | compare <original> <remake> --shots shots.json --out compare | selftest"); process.exit(1); }
  } catch (e) { console.error(e.message); process.exit(1); }
}
