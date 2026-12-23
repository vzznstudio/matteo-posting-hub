import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Probe = { duration: number | null; width: number | null; height: number | null; hasAudio: boolean; fps: number };
/** A piece of the source, or a gap rendered as black frames + silence. */
export type Segment = { start: number; end: number } | { gap: number };
const segLen = (s: Segment) => ("gap" in s ? s.gap : s.end - s.start);

/** Real duration/size of a file on disk (the browser's numbers can't be trusted after edits). */
export async function probe(file: string): Promise<Probe> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,avg_frame_rate", "-of", "json", file]);
  const j = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type: string; width?: number; height?: number; avg_frame_rate?: string }[] };
  const v = j.streams?.find((s) => s.codec_type === "video");
  const d = Number(j.format?.duration);
  return {
    duration: Number.isFinite(d) ? d : null,
    width: v?.width ?? null,
    height: v?.height ?? null,
    hasAudio: !!j.streams?.some((s) => s.codec_type === "audio"),
    fps: parseRate(v?.avg_frame_rate),
  };
}

function parseRate(r?: string) {
  const [a, b] = (r ?? "").split("/").map(Number);
  const f = b ? a / b : a;
  return Number.isFinite(f) && f >= 10 && f <= 120 ? Math.round(f * 1000) / 1000 : 30;
}

/** Clamp, drop too-short pieces; keeps the given order (segments may be reordered by the user). */
export function cleanSegments(raw: unknown, duration: number): Segment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s): Segment => (s && "gap" in s
      ? { gap: Math.min(Math.max(Number(s.gap) || 0, 0), 600) }
      : { start: Math.max(0, Number(s?.start) || 0), end: Math.min(duration, Number(s?.end) || 0) }))
    .filter((s) => segLen(s) >= 0.2)
    .slice(0, 50);
}

/** ffmpeg filter graph: cut each piece (or make a black/silent gap), normalise, join in order, apply gain. */
export function editGraph(segs: Segment[], audio: boolean, gain: number, f: { w: number; h: number; fps: number } = { w: 1080, h: 1920, fps: 30 }) {
  const parts: string[] = [];
  const t = (n: number) => n.toFixed(3);
  // Every piece gets the same size, rate and formats so concat accepts gaps next to clips.
  const vNorm = `scale=${f.w}:${f.h}:force_original_aspect_ratio=decrease,pad=${f.w}:${f.h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${f.fps},format=yuv420p`;
  const aNorm = "aformat=sample_rates=48000:channel_layouts=stereo";
  segs.forEach((s, i) => {
    if ("gap" in s) {
      parts.push(`color=c=black:s=${f.w}x${f.h}:r=${f.fps}:d=${t(s.gap)},${vNorm}[v${i}]`);
      if (audio) parts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${t(s.gap)}[a${i}]`);
    } else {
      parts.push(`[0:v]trim=start=${t(s.start)}:end=${t(s.end)},setpts=PTS-STARTPTS,${vNorm}[v${i}]`);
      if (audio) parts.push(`[0:a]atrim=start=${t(s.start)}:end=${t(s.end)},asetpts=PTS-STARTPTS,${aNorm}[a${i}]`);
    }
  });
  const ins = segs.map((_, i) => (audio ? `[v${i}][a${i}]` : `[v${i}]`)).join("");
  parts.push(`${ins}concat=n=${segs.length}:v=1:a=${audio ? 1 : 0}[vo]${audio ? "[ac]" : ""}`);
  if (audio) parts.push(`[ac]volume=${gain.toFixed(2)}[ao]`);
  return parts.join(";");
}

/** Cut + join segments, set original-sound gain (1 = unchanged, 0 = silent). H.264/AAC MP4, faststart. */
export async function editVideo(input: string, output: string, o: { segments: Segment[]; gain: number; hasAudio: boolean; w: number; h: number; fps: number }) {
  const audio = o.hasAudio && o.gain > 0;
  const args = ["-y", "-v", "error", "-i", input, "-filter_complex", editGraph(o.segments, audio, o.gain, { w: even(o.w), h: even(o.h), fps: o.fps }), "-map", "[vo]"];
  if (audio) args.push("-map", "[ao]", ...AUDIO_OUT);
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output);
  // shortcut: runs in the request (fine for reels up to a few minutes); move to a job queue if clips get long.
  await run("ffmpeg", args, { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 });
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** TikTok's audio spec, used for every output: AAC stereo, 48 kHz, 192 kbps. */
export const AUDIO_OUT = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];

/**
 * MOV/WEBM to MP4 for Postiz, which only accepts real MP4 bytes. H.264/AAC streams are copied
 * (seconds); anything else (HEVC, VP9, Opus...) is re-encoded to H.264/AAC for every platform.
 */
export async function toMp4(input: string, output: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", input]);
  const streams = (JSON.parse(stdout).streams ?? []) as { codec_type: string; codec_name: string }[];
  const v = streams.find((s) => s.codec_type === "video");
  const a = streams.find((s) => s.codec_type === "audio");
  const args = ["-y", "-v", "error", "-i", input, "-map", "0:v:0", "-map", "0:a:0?"];
  args.push(...(v?.codec_name === "h264" ? ["-c:v", "copy"] : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]));
  // Audio always re-encoded (cheap): sources came in mono, at 12-51 kbps, or 44.1/48 kHz mixed.
  if (a) args.push(...AUDIO_OUT);
  args.push("-movflags", "+faststart", output);
  await run("ffmpeg", args, { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 });
}

/** The first video stream's codec name ("h264", "hevc"...), or null when there is none. */
export async function videoCodec(file: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", file]);
  return stdout.trim() || null;
}

/**
 * ffmpeg args that mix a sound into a video: the sound loops to the video's length at `music`
 * volume, the video's own audio stays at `original` (0-1 each). H.264 video is copied, anything
 * else becomes H.264; output is an MP4 every platform takes.
 */
export function bakeArgs(input: string, sound: string, output: string, o: { music: number; original: number; hasAudio: boolean; h264: boolean }) {
  const keep = o.hasAudio && o.original > 0;
  const graph = keep
    ? `[0:a]volume=${o.original.toFixed(2)}[va];[1:a]volume=${o.music.toFixed(2)}[ma];[va][ma]amix=inputs=2:duration=first:normalize=0[a]`
    : `[1:a]volume=${o.music.toFixed(2)}[a]`;
  return [
    "-y", "-v", "error", "-i", input, "-stream_loop", "-1", "-i", sound,
    "-filter_complex", graph, "-map", "0:v:0", "-map", "[a]",
    ...(o.h264 ? ["-c:v", "copy"] : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]),
    ...AUDIO_OUT, "-shortest", "-movflags", "+faststart", output,
  ];
}

export async function bakeAudio(input: string, sound: string, output: string, vol: { music: number; original: number }) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", input]);
  const streams = (JSON.parse(stdout).streams ?? []) as { codec_type: string; codec_name: string }[];
  const h264 = streams.find((s) => s.codec_type === "video")?.codec_name === "h264";
  const hasAudio = streams.some((s) => s.codec_type === "audio");
  // shortcut: runs in the request like editVideo; fine for reels, move to a job queue if clips get long.
  await run("ffmpeg", bakeArgs(input, sound, output, { ...vol, hasAudio, h264 }), { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 });
}

/** One JPEG strip of `count` evenly spaced frames, each `h` px tall, for the editor timeline. */
export async function filmstrip(input: string, output: string, duration: number, count = 12, h = 96) {
  const fps = (count / Math.max(duration, 0.1)).toFixed(4);
  await run("ffmpeg", ["-y", "-v", "error", "-i", input, "-vf", `fps=${fps},scale=-2:${h},tile=${count}x1`, "-frames:v", "1", "-q:v", "5", output],
    { timeout: 120_000 });
}

/** Single JPEG frame for gallery tiles (falls back to the very first frame for tiny clips). */
export async function posterFrame(input: string, output: string) {
  const grab = (at: string) => run("ffmpeg", ["-y", "-v", "error", "-ss", at, "-i", input, "-frames:v", "1", "-vf", "scale=-2:640", "-q:v", "4", output], { timeout: 60_000 });
  await grab("0.5").catch(() => grab("0"));
}

/**
 * Light copy of a video for watching in the panel: 720 px wide, about 1.5 Mbit/s, moov atom first so playback
 * starts at once. The original is what gets posted. Made once per video; concurrent requests share one run.
 */
const previewRuns = new Map<string, Promise<void>>();
export function makePreview(input: string, output: string) {
  if (fs.existsSync(output)) return Promise.resolve();
  let p = previewRuns.get(output);
  if (!p) {
    const tmp = `${output}.part.mp4`;
    p = run("ffmpeg", ["-y", "-v", "error", "-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale='min(720,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28",
      "-maxrate", "1500k", "-bufsize", "3000k", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", tmp], { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 })
      .then(() => fs.renameSync(tmp, output))
      .finally(() => { previewRuns.delete(output); fs.rmSync(tmp, { force: true }); });
    previewRuns.set(output, p);
  }
  return p;
}

const STORY_MAX_S = 60, STORY_MAX_BYTES = 100 * 1024 * 1024; // Instagram's limits for a story video

/** Can this video go up as a story unchanged: upright 9:16, at most a minute, not too big? */
export const fitsStory = (p: Pick<Probe, "width" | "height" | "duration">, bytes: number) =>
  !!p.width && !!p.height && Math.abs(p.width / p.height - 9 / 16) < 0.01 && p.duration != null && p.duration <= STORY_MAX_S && bytes <= STORY_MAX_BYTES;

/** ffmpeg args for a 1080x1920 story: the whole picture or video, on a blurred copy of itself. Videos stop at a minute. */
export function storyArgs(input: string, output: string, o: { video: boolean; hasAudio: boolean }) {
  const graph = "[0:v]split[a][b];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,gblur=sigma=12,scale=1080:1920,setsar=1[bg];"
    + "[b]scale=1080:1920:force_original_aspect_ratio=decrease,setsar=1[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]";
  const head = ["-y", "-v", "error", "-i", input, "-filter_complex", graph, "-map", "[v]"];
  if (!o.video) return [...head, "-frames:v", "1", "-q:v", "2", output];
  return [...head, ...(o.hasAudio ? ["-map", "0:a:0", ...AUDIO_OUT] : []), "-t", String(STORY_MAX_S - 0.5), "-r", "30",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-maxrate", "10M", "-bufsize", "20M", "-movflags", "+faststart", output];
}

export const makeStory = (input: string, output: string, o: { video: boolean; hasAudio: boolean }) =>
  run("ffmpeg", storyArgs(input, output, o), { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 });
