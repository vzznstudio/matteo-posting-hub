import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Probe = { duration: number | null; width: number | null; height: number | null; hasAudio: boolean };
export type Segment = { start: number; end: number };

/** Real duration/size of a file on disk (the browser's numbers can't be trusted after edits). */
export async function probe(file: string): Promise<Probe> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", file]);
  const j = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type: string; width?: number; height?: number }[] };
  const v = j.streams?.find((s) => s.codec_type === "video");
  const d = Number(j.format?.duration);
  return {
    duration: Number.isFinite(d) ? d : null,
    width: v?.width ?? null,
    height: v?.height ?? null,
    hasAudio: !!j.streams?.some((s) => s.codec_type === "audio"),
  };
}

/** Clamp, drop too-short pieces; keeps the given order (segments may be reordered by the user). */
export function cleanSegments(raw: unknown, duration: number): Segment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => ({ start: Math.max(0, Number(s?.start) || 0), end: Math.min(duration, Number(s?.end) || 0) }))
    .filter((s) => s.end - s.start >= 0.2)
    .slice(0, 50);
}

/** ffmpeg filter graph: cut each segment, join them in order, apply the sound gain. */
export function editGraph(segs: Segment[], audio: boolean, gain: number) {
  const parts: string[] = [];
  const t = (n: number) => n.toFixed(3);
  segs.forEach((s, i) => {
    parts.push(`[0:v]trim=start=${t(s.start)}:end=${t(s.end)},setpts=PTS-STARTPTS[v${i}]`);
    if (audio) parts.push(`[0:a]atrim=start=${t(s.start)}:end=${t(s.end)},asetpts=PTS-STARTPTS[a${i}]`);
  });
  const ins = segs.map((_, i) => (audio ? `[v${i}][a${i}]` : `[v${i}]`)).join("");
  parts.push(`${ins}concat=n=${segs.length}:v=1:a=${audio ? 1 : 0}[vo]${audio ? "[ac]" : ""}`);
  if (audio) parts.push(`[ac]volume=${gain.toFixed(2)}[ao]`);
  return parts.join(";");
}

/** Cut + join segments, set original-sound gain (1 = unchanged, 0 = silent). H.264/AAC MP4, faststart. */
export async function editVideo(input: string, output: string, o: { segments: Segment[]; gain: number; hasAudio: boolean }) {
  const audio = o.hasAudio && o.gain > 0;
  const args = ["-y", "-v", "error", "-i", input, "-filter_complex", editGraph(o.segments, audio, o.gain), "-map", "[vo]"];
  if (audio) args.push("-map", "[ao]", "-c:a", "aac", "-b:a", "192k");
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output);
  // shortcut: runs in the request (fine for reels up to a few minutes); move to a job queue if clips get long.
  await run("ffmpeg", args, { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 });
}

/** One JPEG strip of `count` evenly spaced frames, each `h` px tall, for the editor timeline. */
export async function filmstrip(input: string, output: string, duration: number, count = 12, h = 96) {
  const fps = (count / Math.max(duration, 0.1)).toFixed(4);
  await run("ffmpeg", ["-y", "-v", "error", "-i", input, "-vf", `fps=${fps},scale=-2:${h},tile=${count}x1`, "-frames:v", "1", "-q:v", "5", output],
    { timeout: 120_000 });
}
