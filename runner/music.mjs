#!/usr/bin/env node
// Library music for generated reels: picks a free-to-use song that fits, mixes it in, and keeps the log of
// which song each post used. Everything lives in runner/music/ (or MUSIC_DIR): library.json (the music sheet's
// JSON), the audio files it points to with "path", config.json (the switch) and used.jsonl (the log).
//
//   node music.mjs sets <context.json> --mode full|voice           the sets that fit this job, to choose from
//   node music.mjs pick <context.json> --mode full|voice [--set "Gym hard"] [--energy 1-5]   writes music.json
//   node music.mjs mix <video> <out.mp4> [--music music.json]      mixes the picked song in
//   node music.mjs log [n]                                         the last n uses, newest first
//
// full  = nobody speaks: the song replaces the video's sound, at normal volume.
// voice = someone speaks: the song sits under the voice at config.voiceVolume (30%).
// Exit 4 = no song for this job (off, no fitting song); exit 5 = the video already has music under the voice.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
export const MUSIC_DIR = process.env.MUSIC_DIR || path.join(DIR, "music");
const LOUDNESS = -14; // LUFS, what Instagram, TikTok and YouTube play at
const PICK_HOLDS_DAYS = 3; // a pick that never became a post stops counting after this
const CAPTION_MAX = 2200; // Instagram and TikTok
const CALM = "Calm wellness"; // under a voice when a niche's own sets are for reels without speech
/**
 * Quietest moments of a voice alone fall far below its loud ones; a music bed fills them up. Measured on 12 talking
 * reels of December 2026: -24 to -36 dB. Below -30 the bed is so faint that a song at 30% covers it.
 */
export const BED_DB = -30;

const DEFAULTS = { on: false, voiceVolume: 0.3, niches: ["male workout", "female workout", "wellness and diet"] };

class Stop extends Error { constructor(message, code) { super(message); this.code = code; } }

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
export const songId = (s) => `${s.artist} - ${s.title}`;

export function loadConfig(dir = MUSIC_DIR) {
  const f = path.join(dir, "config.json");
  return { ...DEFAULTS, ...(fs.existsSync(f) ? readJson(f) : {}) };
}

/** Latest line per job, oldest first. Picks that were never posted drop out after a few days. */
export function currentUses(lines, now = Date.now()) {
  const byJob = new Map();
  for (const l of lines) { byJob.delete(l.jobId); byJob.set(l.jobId, l); }
  return [...byJob.values()].filter((l) => l.state === "posted" || now - Date.parse(l.at) < PICK_HOLDS_DAYS * 86400_000);
}

function readLog(dir = MUSIC_DIR) {
  const f = path.join(dir, "used.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

const appendLog = (entry, dir = MUSIC_DIR) => fs.appendFileSync(path.join(dir, "used.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");

/** The library's sets for a niche. Under a voice: not the ones marked for reels where no one speaks. */
export function fittingSets(library, niche, mode) {
  const fits = library.sets.filter((s) => String(s.fits).split(",").some((f) => same(f, niche)));
  if (mode === "full") return fits;
  const quiet = fits.filter((s) => !/no one is speaking/i.test(s.choose_when ?? ""));
  return quiet.length ? quiet : library.sets.filter((s) => same(s.set, CALM));
}

/** Songs that may be used: downloaded, not blocked, with a credit line, and without vocals when someone speaks. */
export function usable(songs, sets, mode, exists) {
  return songs.filter((s) => s.path && s.credit && !s.blocked && sets.some((x) => same(x.set, s.set))
    && (mode === "full" || same(s.voice, "None")) && exists(s.path));
}

/**
 * The next song: least used on this page, then least used anywhere, then the one unused for longest, then the
 * nearest energy. So every fitting song plays once before one comes back.
 */
export function choose(songs, uses, { groupId, energy }) {
  const stat = songs.map((s, i) => {
    const mine = uses.filter((u) => u.songId === songId(s));
    return { s, i, page: mine.filter((u) => u.groupId === groupId).length, all: mine.length,
      last: Math.max(0, ...mine.map((u) => Date.parse(u.at) || 0)), off: energy ? Math.abs((s.energy ?? 3) - energy) : 0 };
  });
  stat.sort((a, b) => a.page - b.page || a.all - b.all || a.last - b.last || a.off - b.off || a.i - b.i);
  return stat[0]?.s ?? null;
}

/** The caption with the song's credit line at its end, once, within the platforms' limit. */
export function withCredit(caption, credit) {
  const body = String(caption ?? "").trim();
  const line = String(credit ?? "").trim();
  if (!line || body.includes(line)) return body;
  const room = CAPTION_MAX - line.length - 2;
  return `${body.length > room ? body.slice(0, room).trimEnd() : body}\n\n${line}`.trim();
}

/** The song mixed into the video of the job in `cwd`, or null. */
export function mixedSong(cwd = process.cwd()) {
  const f = path.join(cwd, "music.json");
  if (!fs.existsSync(f)) return null;
  const m = readJson(f);
  return m.mixed ? m : null;
}

export function logPosted(m, mediaId) {
  appendLog({ state: "posted", jobId: m.jobId, groupId: m.groupId, group: m.group, reel: m.reel, slotAt: m.slotAt, songId: m.songId, set: m.set, mode: m.mode, mediaId });
}

// --- sound ---

function ff(args, opt = {}) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args], { maxBuffer: 1 << 29, ...opt });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr.toString().slice(-600)}`);
  return r;
}

function probe(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,duration", "-of", "json", file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffprobe ${file}: ${r.stderr}`);
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s) => s.codec_type === "video");
  return { duration: Number(v?.duration ?? j.format.duration) || Number(j.format.duration), h264: v?.codec_name === "h264", audio: j.streams.some((s) => s.codec_type === "audio") };
}

/** Integrated loudness in LUFS of a file, or of a part of it. */
function lufs(file, start = 0, len = 0) {
  const r = ff(["-ss", String(start), ...(len ? ["-t", String(len)] : []), "-i", file, "-vn", "-af", "ebur128", "-f", "null", "-"]);
  const i = Number(r.stderr.toString().split("Summary:").pop().match(/I:\s*(-?[\d.]+) LUFS/)?.[1]);
  return Number.isFinite(i) && i > -70 ? i : null;
}

/** Loudness in dB of every 50 ms of a file. */
export function frames(file) {
  const pcm = ff(["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"]).stdout;
  const a = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)));
  const out = [];
  for (let i = 0; i + 800 <= a.length; i += 800) {
    let e = 0;
    for (let k = i; k < i + 800; k++) e += a[k] * a[k];
    out.push(10 * Math.log10(e / 800 / 32768 ** 2 + 1e-9));
  }
  return out;
}

/** How far the quietest moments sit below the loud ones, in dB. */
export function floorBelowVoice(db) {
  const s = [...db].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length * 0.05)] - s[Math.floor(s.length * 0.9)] : -Infinity;
}

/**
 * Where in the song to start, in seconds: the loudest stretch as long as the video, and without speech one that opens
 * on a jump in level (the drop). A song hardly longer than the video plays from its beginning.
 */
export function bestStart(db, len, mode) {
  const n = Math.round(len * 20);
  if (db.length <= n + 20) return 0;
  const p = [0];
  for (const x of db) p.push(p[p.length - 1] + 10 ** (x / 10));
  const mean = (a, b) => 10 * Math.log10((p[b] - p[a]) / (b - a) + 1e-9);
  let best = 0, top = -Infinity;
  for (let i = 0; i + n <= db.length; i++) {
    const jump = mode === "full" && i >= 20 ? Math.min(12, Math.max(0, mean(i, Math.min(i + 20, db.length)) - mean(i - 20, i))) : 0;
    const score = mean(i, i + n) + jump * 0.5;
    if (score > top + 0.01) { top = score; best = i; }
  }
  return best / 20;
}

const gain = (from, to, max) => Math.min(max, to - (from ?? to));

export function mix(video, song, out, { mode, voiceVolume }) {
  const v = probe(video);
  if (mode === "voice") {
    if (!v.audio) throw new Error("The video has no sound, so there is no voice to put a song under");
    const floor = floorBelowVoice(frames(video));
    if (floor > BED_DB) throw new Stop(`The video already has music or steady noise under the voice (${floor.toFixed(0)} dB), so no song was added`, 5);
  }
  const start = bestStart(frames(song), v.duration, mode);
  const musicAt = LOUDNESS + (mode === "voice" ? 20 * Math.log10(voiceVolume) : 0);
  const g = gain(lufs(song, start, v.duration), musicAt, 12).toFixed(2);
  const fadeOut = Math.min(1, v.duration / 4);
  const t = v.duration.toFixed(3);
  const bed = `[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${t},volume=${g}dB,afade=t=in:d=${mode === "voice" ? 0.4 : 0.03},afade=t=out:st=${(v.duration - fadeOut).toFixed(3)}:d=${fadeOut}[m]`;
  const limit = "alimiter=limit=0.89:level=0:latency=1";
  const graph = mode === "voice"
    ? `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${t},volume=${gain(lufs(video), LOUDNESS, 12).toFixed(2)}dB[v];${bed};[v][m]amix=inputs=2:duration=first:normalize=0,${limit}[a]`
    : `${bed};[m]${limit}[a]`;
  ff(["-v", "error", "-i", video, "-stream_loop", "-1", "-ss", String(start), "-i", song, "-filter_complex", graph, "-map", "0:v:0", "-map", "[a]",
    ...(v.h264 ? ["-c:v", "copy"] : ["-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p"]),
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", t, "-movflags", "+faststart", out]);
  return { start, seconds: v.duration };
}

// --- commands ---

function jobInfo(file) {
  const c = readJson(file);
  const niche = c.reference?.niche;
  if (!c.job?.id || !niche) throw new Error(`${file} holds no generate job with a reference`);
  return { jobId: c.job.id, slotAt: c.job.slotAt ?? null, groupId: c.group?.id ?? c.job.groupId, group: c.group?.name ?? "", reel: c.reference.num ?? null, niche, feedback: !!c.job.payload?.feedback?.length };
}

function forJob(file, mode) {
  if (mode !== "full" && mode !== "voice") throw new Error("--mode must be full (nobody speaks) or voice (someone speaks)");
  const cfg = loadConfig();
  if (!cfg.on) throw new Stop("Library music is switched off", 4);
  const job = jobInfo(file);
  if (!cfg.niches.some((n) => same(n, job.niche))) throw new Stop(`Library music is not used for ${job.niche}`, 4);
  const library = readJson(path.join(MUSIC_DIR, "library.json"));
  const sets = fittingSets(library, job.niche, mode);
  const songs = usable(library.free, sets, mode, (p) => {
    const full = path.resolve(MUSIC_DIR, p);
    return full.startsWith(path.resolve(MUSIC_DIR) + path.sep) && fs.existsSync(full);
  });
  return { cfg, job, sets, songs };
}

const flag = (a, name) => { const i = a.indexOf(name); return i >= 0 ? a[i + 1] : undefined; };

function main([cmd, ...a]) {
  const mode = flag(a, "--mode");
  if (cmd === "sets") {
    const { sets, songs } = forJob(a[0], mode);
    return { sets: sets.map((s) => ({ set: s.set, choose_when: s.choose_when, feel: s.feel, songs: songs.filter((x) => same(x.set, s.set)).length })) };
  }
  if (cmd === "pick") {
    const file = path.join(process.cwd(), "music.json");
    fs.rmSync(file, { force: true }); // never a leftover from an earlier run of this job
    const { job, songs } = forJob(a[0], mode);
    const set = flag(a, "--set");
    const log = readLog();
    const before = log.filter((l) => l.jobId === job.jobId).pop();
    // A run picked up again keeps its song; a video sent back after it was posted gets another.
    const kept = before?.state === "picked" && before.mode === mode ? songs.find((s) => songId(s) === before.songId) : null;
    const inSet = set ? songs.filter((s) => same(s.set, set)) : [];
    const song = kept ?? choose(inSet.length ? inSet : songs, currentUses(log), { groupId: job.groupId, energy: Number(flag(a, "--energy")) || 0 });
    if (!song) throw new Stop("No downloaded song fits this reel", 4);
    const m = { songId: songId(song), title: song.title, artist: song.artist, set: song.set, credit: song.credit, source: song.source, path: song.path, mode, ...job };
    fs.writeFileSync(file, JSON.stringify(m, null, 2));
    if (!kept) appendLog({ state: "picked", jobId: m.jobId, groupId: m.groupId, group: m.group, reel: m.reel, slotAt: m.slotAt, songId: m.songId, set: m.set, mode });
    return { song: m.songId, set: m.set, vibe: song.vibe, energy: song.energy, mode, file };
  }
  if (cmd === "mix") {
    const file = flag(a, "--music") ?? path.join(process.cwd(), "music.json");
    const m = readJson(file);
    const cfg = loadConfig();
    const r = mix(a[0], path.join(MUSIC_DIR, m.path), a[1], { mode: m.mode, voiceVolume: cfg.voiceVolume });
    fs.writeFileSync(file, JSON.stringify({ ...m, mixed: true, start: r.start, volume: m.mode === "voice" ? cfg.voiceVolume : 1 }, null, 2));
    return { out: a[1], song: m.songId, mode: m.mode, ...r };
  }
  if (cmd === "log") return currentUses(readLog()).reverse().slice(0, Number(a[0]) || 20);
  throw new Error("usage: music.mjs sets|pick|mix|log ...");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(main(process.argv.slice(2)), null, 1)); }
  catch (e) {
    console.log(JSON.stringify({ song: null, reason: e.message }));
    process.exit(e.code === 4 || e.code === 5 ? e.code : 1);
  }
}
