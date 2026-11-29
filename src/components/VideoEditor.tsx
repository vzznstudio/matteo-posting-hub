"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Scissors, Trash2, Undo2, Volume2, VolumeX } from "lucide-react";
import type { MediaDTO } from "@/lib/types";
import { locate, MIN_SEG, offsetOf, segLen, splitAt, total, type Seg } from "@/lib/timeline";
import { api, Button, RangeSlider, useEscape, useToast } from "./ui";

export const fmtTime = (t: number) =>
  `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}${t < 60 ? "." + Math.floor((t % 1) * 10) : ""}`;

let seq = 0;
const newId = () => `s${++seq}`;

/**
 * Basic video editor: trim, split, delete and reorder pieces, set original sound.
 * Plays the edit live in the browser; the server (ffmpeg) renders it as a new file. The original is kept.
 */
export function VideoEditor({ m, onClose, onSaved }: { m: MediaDTO; onClose: () => void; onSaved: (n: MediaDTO) => void }) {
  const toast = useToast();
  useEscape(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(m.duration ?? 0);
  const [segs, setSegs] = useState<Seg[]>(() => (m.duration ? [{ id: newId(), start: 0, end: m.duration }] : []));
  const [history, setHistory] = useState<Seg[][]>([]);
  const [sel, setSel] = useState(0);
  const [pos, setPos] = useState(0); // edited-timeline time
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [saving, setSaving] = useState(false);
  const [strip, setStrip] = useState(true);
  const segsRef = useRef(segs);
  segsRef.current = segs;
  const len = total(segs);

  function commit(next: Seg[], nextSel = sel) {
    setHistory((h) => [...h.slice(-30), segs]);
    setSegs(next);
    setSel(Math.min(nextSel, next.length - 1));
  }
  function seek(t: number) {
    const clamped = Math.min(Math.max(t, 0), Math.max(total(segsRef.current) - 0.01, 0));
    setPos(clamped);
    if (video.current) video.current.currentTime = locate(segsRef.current, clamped).src;
  }

  // Play the edit: when a piece ends, jump to the next piece's start; loop at the end.
  function onTime() {
    const v = video.current;
    const list = segsRef.current;
    if (!v || !list.length) return;
    const { index, offset } = locate(list, pos);
    const s = list[index];
    if (v.currentTime >= s.end - 0.03 || v.currentTime < s.start - 0.3) {
      const next = index + 1 < list.length ? index + 1 : 0;
      v.currentTime = list[next].start;
      setPos(offsetOf(list, next));
      return;
    }
    setPos(offset + (v.currentTime - s.start));
  }

  useEffect(() => { if (video.current) video.current.volume = Math.min(1, volume / 100); }, [volume]);
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);

  function togglePlay() {
    const v = video.current;
    if (!v) return;
    if (v.paused) { void v.play(); setPlaying(true); } else { v.pause(); setPlaying(false); }
  }

  function split() {
    const next = splitAt(segs, pos, newId);
    if (next === segs) return toast("Move the playhead away from the edge of a piece to split", "error");
    commit(next, locate(next, pos).index);
  }
  function remove() {
    if (segs.length < 2) return toast("Keep at least one piece", "error");
    const next = segs.filter((_, i) => i !== sel);
    commit(next, Math.max(0, sel - 1));
    seek(offsetOf(next, Math.max(0, sel - 1)));
  }
  function move(dir: -1 | 1) {
    const j = sel + dir;
    if (j < 0 || j >= segs.length) return;
    const next = [...segs];
    [next[sel], next[j]] = [next[j], next[sel]];
    commit(next, j);
    seek(offsetOf(next, j));
  }
  function undo() {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setSegs(prev);
    setSel((s) => Math.min(s, prev.length - 1));
  }

  // Drag a handle of the selected piece to trim it. Pointer events cover touch + mouse.
  function dragHandle(e: React.PointerEvent, edge: "start" | "end") {
    e.preventDefault();
    e.stopPropagation();
    const width = bar.current?.clientWidth ?? 1;
    const perPx = len / width;
    const x0 = e.clientX;
    const s0 = segs[sel];
    const before = segs;
    let moved = false;
    video.current?.pause();
    setPlaying(false);
    const onMove = (ev: PointerEvent) => {
      moved = true;
      const d = (ev.clientX - x0) * perPx;
      const s = edge === "start"
        ? { ...s0, start: Math.min(Math.max(0, s0.start + d), s0.end - MIN_SEG) }
        : { ...s0, end: Math.max(Math.min(dur, s0.end + d), s0.start + MIN_SEG) };
      setSegs((list) => list.map((x, i) => (i === sel ? s : x)));
      if (video.current) video.current.currentTime = edge === "start" ? s.start : s.end - 0.05;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) setHistory((h) => [...h.slice(-30), before]);
      setPos(offsetOf(segsRef.current, sel) + (edge === "start" ? 0 : segLen(segsRef.current[sel]) - 0.05));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function tapBar(e: React.PointerEvent) {
    const r = bar.current!.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * len;
    seek(t);
    setSel(locate(segs, t).index);
  }

  async function save() {
    setSaving(true);
    video.current?.pause();
    setPlaying(false);
    try {
      onSaved(await api<MediaDTO>(`/api/media/${m.id}`, {
        method: "POST",
        json: { segments: segs.map(({ start, end }) => ({ start, end })), volume },
      }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const unchanged = segs.length === 1 && segs[0].start < 0.05 && segs[0].end > dur - 0.05 && volume === 100;
  const tool = "flex min-h-12 min-w-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-muted transition-colors hover:bg-elev hover:text-ink active:bg-elev2 disabled:opacity-30";

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/80" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Edit video"
        className="fixed inset-0 z-50 mx-auto flex w-full max-w-[520px] flex-col bg-bg sm:inset-y-6 sm:rounded-[28px] sm:border sm:border-line"
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <header className="flex items-center justify-between gap-2 px-3 py-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <div className="text-[15px] font-semibold">Edit video</div>
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={saving || unchanged || !len}>
            {saving ? "Saving…" : "Save copy"}
          </Button>
        </header>

        <div className="relative min-h-0 flex-1 px-4">
          <button type="button" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"} className="relative mx-auto block h-full max-h-full overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: m.width && m.height ? `${m.width}/${m.height}` : "9/16" }}>
            <video
              ref={video}
              src={m.url}
              className="size-full object-contain"
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && (!segs.length || Math.abs(d - dur) > 0.05)) {
                  setDur(d);
                  setSegs([{ id: newId(), start: 0, end: d }]);
                }
              }}
              onTimeUpdate={onTime}
              onPause={() => setPlaying(false)}
              onPlay={() => setPlaying(true)}
            />
            {!playing && (
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-16 items-center justify-center rounded-full bg-black/55 backdrop-blur"><Play className="ml-1 size-7 fill-white" /></span>
              </span>
            )}
          </button>
          {saving && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-[13px] text-muted">
              <span className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" />
              Rendering your clip…
            </div>
          )}
        </div>

        <div className="space-y-3 px-4 pt-3 pb-3">
          <div className="flex items-center justify-between text-[12.5px] text-muted">
            <button onClick={togglePlay} className="flex size-10 items-center justify-center rounded-full hover:bg-elev" aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
            </button>
            <span className="tabular"><b className="text-ink">{fmtTime(pos)}</b> / {fmtTime(len)}</span>
            <button onClick={() => setMuted((x) => !x)} className="flex size-10 items-center justify-center rounded-full hover:bg-elev" aria-label={muted ? "Sound on" : "Sound off"}>
              {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            </button>
          </div>

          {/* Timeline: one block per piece, sized by its length, showing its own frames. */}
          <div ref={bar} onPointerDown={tapBar} className="relative flex h-16 touch-none gap-[3px] select-none">
            {segs.map((s, i) => {
              const on = i === sel;
              const w = (segLen(s) / (len || 1)) * 100;
              return (
                <div key={s.id} className={`relative h-full overflow-hidden rounded-lg ${on ? "ring-2 ring-accent" : "opacity-80"}`} style={{ width: `${w}%` }}>
                  {strip && dur > 0 && (
                    <div
                      className="absolute inset-y-0"
                      style={{
                        left: `${(-s.start / segLen(s)) * 100}%`,
                        width: `${(dur / segLen(s)) * 100}%`,
                        backgroundImage: `url(/api/media/${m.id}/filmstrip)`,
                        backgroundSize: "100% 100%",
                      }}
                    />
                  )}
                  {!strip && <div className="absolute inset-0 bg-elev2" />}
                  <span className={`tabular absolute bottom-1 ${on ? "left-6" : "left-1.5"} rounded bg-black/65 px-1 text-[10px] font-semibold`}>{fmtTime(segLen(s))}</span>
                  {on && (
                    <>
                      <span onPointerDown={(e) => dragHandle(e, "start")} aria-label="Trim start" className="absolute inset-y-0 left-0 flex w-5 cursor-ew-resize items-center justify-center bg-accent">
                        <ChevronLeft className="size-4" strokeWidth={3} />
                      </span>
                      <span onPointerDown={(e) => dragHandle(e, "end")} aria-label="Trim end" className="absolute inset-y-0 right-0 flex w-5 cursor-ew-resize items-center justify-center bg-accent">
                        <ChevronRight className="size-4" strokeWidth={3} />
                      </span>
                    </>
                  )}
                </div>
              );
            })}
            <span className="pointer-events-none absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]" style={{ left: `${(pos / (len || 1)) * 100}%` }} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/media/${m.id}/filmstrip`} alt="" hidden onError={() => setStrip(false)} />
          </div>

          <div className="flex gap-1">
            <button className={tool} onClick={split}><Scissors className="size-5" />Split</button>
            <button className={tool} onClick={remove} disabled={segs.length < 2}><Trash2 className="size-5" />Delete</button>
            <button className={tool} onClick={() => move(-1)} disabled={sel === 0}><ChevronLeft className="size-5" />Move</button>
            <button className={tool} onClick={() => move(1)} disabled={sel >= segs.length - 1}><ChevronRight className="size-5" />Move</button>
            <button className={tool} onClick={undo} disabled={!history.length}><Undo2 className="size-5" />Undo</button>
            <button className={tool} onClick={() => { commit([{ id: newId(), start: 0, end: dur }], 0); seek(0); setVolume(100); }} disabled={unchanged}>
              <RotateCcw className="size-5" />Reset
            </button>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-surface px-3 py-1">
            <span className="w-[96px] shrink-0 text-[12.5px] text-muted">Original sound</span>
            <RangeSlider label="Original sound volume" value={[volume]} onChange={([v]) => setVolume(v)} min={0} max={200} step={5} />
            <span className="tabular w-11 shrink-0 text-right text-[12.5px] font-semibold">{volume}%</span>
          </div>
          <p className="text-center text-[11.5px] text-faint">
            Tap a piece to select it, drag its blue edges to trim. Saves as a new clip; the original stays in the gallery.
          </p>
        </div>
      </motion.div>
    </>
  );
}
