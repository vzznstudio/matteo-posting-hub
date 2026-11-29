"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { MediaDTO } from "@/lib/types";
import { api, Button, fmtTime, RangeSlider, useEscape, useToast } from "./ui";

const MIN_LEN = 0.5;

/**
 * Simple trimmer (like the iPhone Photos app): the whole video as a filmstrip, drag the left handle
 * to cut the start and the right handle to cut the end. The preview shows the exact frame at the
 * edge while dragging. Saves a new clip (ffmpeg on the server); the original is kept.
 */
export function VideoEditor({ m, onClose, onSaved }: { m: MediaDTO; onClose: () => void; onSaved: (n: MediaDTO) => void }) {
  const toast = useToast();
  useEscape(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(m.duration ?? 0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(m.duration ?? 0);
  const [pos, setPos] = useState(0); // playhead, in source seconds
  const [playing, setPlaying] = useState(false);
  const [dragging, setDragging] = useState<"start" | "end" | "head" | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [saving, setSaving] = useState(false);
  const [frames, setFrames] = useState(true);
  const range = useRef({ start: 0, end: m.duration ?? 0 });
  range.current = { start, end };

  const pct = (t: number) => `${(t / (dur || 1)) * 100}%`;

  function seek(t: number) {
    const v = video.current;
    if (v) v.currentTime = t;
    setPos(t);
  }

  // Play only the kept part; at the end, stop and rest on the start again.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (!v) return;
      if (v.currentTime >= range.current.end - 0.03) {
        v.pause();
        setPlaying(false);
        seek(range.current.start);
        return;
      }
      setPos(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (video.current) video.current.volume = Math.min(1, volume / 100); }, [volume]);
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);

  function togglePlay() {
    const v = video.current;
    if (!v) return;
    if (playing) { v.pause(); setPlaying(false); return; }
    if (v.currentTime < start || v.currentTime >= end - 0.05) v.currentTime = start;
    void v.play().then(() => setPlaying(true)).catch(() => {});
  }

  /** Drag a handle (or the playhead). Pointer events cover mouse and touch. */
  function drag(e: React.PointerEvent, what: "start" | "end" | "head") {
    e.preventDefault();
    e.stopPropagation();
    const el = strip.current;
    if (!el || !dur) return;
    video.current?.pause();
    setPlaying(false);
    setDragging(what);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const toTime = (x: number) => {
      const r = el.getBoundingClientRect();
      return Math.min(Math.max(((x - r.left) / r.width) * dur, 0), dur);
    };
    const move = (x: number) => {
      const t = toTime(x);
      const { start: s, end: en } = range.current;
      if (what === "start") { const v = Math.min(t, en - MIN_LEN); setStart(v); seek(v); }
      else if (what === "end") { const v = Math.max(t, s + MIN_LEN); setEnd(v); seek(v); }
      else seek(Math.min(Math.max(t, s), en));
    };
    move(e.clientX);
    const onMove = (ev: PointerEvent) => move(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setDragging(null);
      // After a trim the playhead rests at the start of the kept part.
      if (what !== "head") seek(range.current.start);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async function save() {
    video.current?.pause();
    setPlaying(false);
    setSaving(true);
    try {
      onSaved(await api<MediaDTO>(`/api/media/${m.id}`, { method: "POST", json: { segments: [{ start, end }], volume } }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const unchanged = start < 0.05 && end > dur - 0.05 && volume === 100;
  const handle = "absolute inset-y-0 z-10 flex w-6 touch-none cursor-ew-resize items-center justify-center bg-white text-black active:bg-accent";

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/80" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Trim video"
        className="fixed inset-0 z-50 mx-auto flex w-full max-w-[600px] flex-col bg-bg sm:inset-y-6 sm:overflow-hidden sm:rounded-[28px] sm:border sm:border-line"
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <header className="flex items-center justify-between gap-2 px-3 py-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <div className="text-[15px] font-semibold">Trim video</div>
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={saving || unchanged || !dur}>
            {saving ? "Saving…" : "Save copy"}
          </Button>
        </header>

        {/* Preview: shows the exact frame under the handle while trimming */}
        <div className="relative min-h-0 flex-1 px-4">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="relative mx-auto block h-full max-h-full overflow-hidden rounded-2xl bg-black"
            style={{ aspectRatio: m.width && m.height ? `${m.width}/${m.height}` : "9/16" }}
          >
            <video
              ref={video}
              src={m.url}
              className="size-full object-contain"
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && Math.abs(d - dur) > 0.05) { setDur(d); setEnd(d); }
              }}
            />
            {dragging && dragging !== "head" && (
              <span className="tabular absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-white px-3 py-1 text-[13px] font-semibold text-black">
                {dragging === "start" ? "Start" : "End"} {fmtTime(dragging === "start" ? start : end)}
              </span>
            )}
            {!playing && !dragging && (
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-16 items-center justify-center rounded-full bg-black/55 backdrop-blur"><Play className="ml-1 size-7 fill-white" /></span>
              </span>
            )}
          </button>
          {saving && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-[13px] text-muted">
              <span className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" />
              Saving your clip…
            </div>
          )}
        </div>

        <div className="space-y-3 px-4 pt-3 pb-4">
          <div className="flex items-center justify-between text-[12.5px] text-muted">
            <button onClick={togglePlay} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
            </button>
            <span className="tabular">
              <span className="text-ink">{fmtTime(start)}</span> – <span className="text-ink">{fmtTime(end)}</span> · <b className="text-ink">{fmtTime(end - start)}</b>
            </span>
            <button onClick={() => setMuted((x) => !x)} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label={muted ? "Sound on" : "Sound off"}>
              {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            </button>
          </div>

          {/* Trim bar: whole video as frames; the white frame marks what is kept. */}
          <div className="px-6">
            <div
              ref={strip}
              onPointerDown={(e) => drag(e, "head")}
              className="relative h-16 touch-none rounded-lg bg-elev2 select-none"
              style={frames ? { backgroundImage: `url(/api/media/${m.id}/filmstrip)`, backgroundSize: "100% 100%" } : undefined}
            >
              {/* dimmed cut-off parts */}
              <span className="absolute inset-y-0 left-0 rounded-l-lg bg-black/70" style={{ width: pct(start) }} />
              <span className="absolute inset-y-0 right-0 rounded-r-lg bg-black/70" style={{ width: `calc(100% - ${pct(end)})` }} />
              {/* kept part */}
              <div className="absolute -inset-y-[3px] border-y-[3px] border-white" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }}>
                <span onPointerDown={(e) => drag(e, "start")} aria-label="Trim start" className={`${handle} -left-6 rounded-l-lg`}>
                  <span className="h-5 w-[3px] rounded bg-black/60" />
                </span>
                <span onPointerDown={(e) => drag(e, "end")} aria-label="Trim end" className={`${handle} -right-6 rounded-r-lg`}>
                  <span className="h-5 w-[3px] rounded bg-black/60" />
                </span>
              </div>
              {/* playhead */}
              <span className="pointer-events-none absolute -inset-y-2 z-20 w-[3px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_6px_rgba(0,0,0,0.9)]" style={{ left: pct(pos) }} />
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/media/${m.id}/filmstrip`} alt="" hidden onError={() => setFrames(false)} />
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-surface px-3 py-0.5">
            <span className="w-[96px] shrink-0 text-[12.5px] text-muted">Original sound</span>
            <RangeSlider label="Original sound volume" value={[volume]} onChange={([v]) => setVolume(v)} min={0} max={200} step={5} />
            <span className="tabular w-11 shrink-0 text-right text-[12.5px] font-semibold">{volume}%</span>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-[11.5px] text-faint">Drag the white edges to cut the start or the end. Saves a new clip.</p>
            <button
              onClick={() => { setStart(0); setEnd(dur); setVolume(100); seek(0); }}
              disabled={unchanged}
              className="flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-muted hover:bg-elev hover:text-ink disabled:opacity-30"
            >
              <RotateCcw className="size-3.5" /> Reset
            </button>
          </div>
        </div>
      </motion.div>
    </>
  );
}
