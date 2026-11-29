import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Probe = { duration: number | null; width: number | null; height: number | null; hasAudio: boolean };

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

/** Frame-accurate cut + original-sound gain (1 = unchanged). Re-encodes to H.264/AAC MP4 with faststart. */
export async function editVideo(input: string, output: string, o: { start: number; end: number; gain: number; hasAudio: boolean }) {
  const args = ["-y", "-v", "error", "-ss", o.start.toFixed(3), "-to", o.end.toFixed(3), "-i", input,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"];
  if (!o.hasAudio) args.push("-an");
  else if (o.gain === 0) args.push("-an");
  else args.push("-af", `volume=${o.gain.toFixed(2)}`, "-c:a", "aac", "-b:a", "192k");
  args.push("-movflags", "+faststart", output);
  // shortcut: runs in the request (fine for reels up to a few minutes); move to a job queue if clips get long.
  await run("ffmpeg", args, { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024 });
}
