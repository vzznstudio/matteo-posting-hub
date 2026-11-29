"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight, Minus, Pause, Play, Plus, RotateCcw, Scissors, Trash2, Undo2, Volume2, VolumeX } from "lucide-react";
import type { MediaDTO } from "@/lib/types";
import { itemLen, locate, MIN_SEG, offsetOf, removeAt, splitAt, total, type Item } from "@/lib/timeline";
import { api, Button, RangeSlider, useEscape, useToast } from "./ui";

export const fmtTime = (t: number) =>
  `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}${t < 60 ? "." + Math.floor((t % 1) * 10) : ""}`;

// Random, not a counter: a module counter restarts on reload and collides with ids already in state.
const newId = () => Math.random().toString(36).slice(2, 10);
const spring = { type: "spring", stiffness: 520, damping: 42, mass: 0.8 } as const;

/**
 * Phone-style video editor (VN / CapCut flow): the playhead stays in the middle and the timeline
 * scrolls under it at a fixed scale. Split at the playhead, delete leaves a gap, deleting a gap closes it.
 * The edit plays live here; the server (ffmpeg) renders it as a new file and keeps the original.
 */
export function VideoEditor({ m, onClose, onSaved }: { m: MediaDTO; onClose: () => void; onSaved: (n: MediaDTO) => void }) {
  const toast = useToast();
  useEscape(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(m.duration ?? 0);
  const [items, setItems] = useState<Item[]>(() => (m.duration ? [{ id: newId(), kind: "clip", start: 0, end: m.duration }] : []));
  const [history, setHistory] = useState<Item[][]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [pps, setPps] = useState(40); // pixels per second: fixed scale, so trimming never stretches frames
  const [half, setHalf] = useState(160);
  const [saving, setSaving] = useState(false);
  const [cutFlash, setCutFlash] = useState(0);
  // While a start edge is dragged, the clip is pushed right by shiftPx so its edge follows the finger;
  // on release the gap closes with a layout animation (ripple).
  const [trimming, setTrimming] = useState<{ id: string; edge: "start" | "end"; shiftPx: number; at: number } | null>(null);
  const [strip, setStrip] = useState(true);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const posRef = useRef(0);
  const ppsRef = useRef(pps);
  ppsRef.current = pps;
  const programmatic = useRef(false);
  const len = total(items);
  const selIndex = items.findIndex((x) => x.id === selId);
  const sel = selIndex >= 0 ? items[selIndex] : null;
  const here = items.length ? locate(items, pos) : null;
  const inGap = here ? items[here.index]?.kind === "gap" : false;

  // Fit roughly the whole clip in ~1.6 screens on first layout; half = room so 0s and the end reach the playhead.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setHalf(Math.round(el.clientWidth / 2));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (dur && scroller.current) setPps(fitPps(dur));
  }, [dur]);

  /** Scale that shows a clip of length l across ~85% of the timeline width. */
  function fitPps(l: number) {
    const w = scroller.current?.clientWidth ?? 320;
    return Math.min(160, Math.max(8, (w * 0.85) / Math.max(l, 0.5)));
  }

  const scrollTo = useCallback((t: number) => {
    const el = scroller.current;
    if (!el) return;
    programmatic.current = true;
    el.scrollLeft = t * ppsRef.current;
    requestAnimationFrame(() => { programmatic.current = false; });
  }, []);

  /** Show the frame at edited time t (video seek, or black during a gap). */
  const showAt = useCallback((t: number) => {
    const list = itemsRef.current;
    const v = video.current;
    if (!list.length || !v) return;
    const { index, local } = locate(list, t);
    const x = list[index];
    if (x.kind === "clip") v.currentTime = x.start + local;
  }, []);

  function setTime(t: number, opts: { scroll?: boolean } = {}) {
    const clamped = Math.min(Math.max(t, 0), Math.max(total(itemsRef.current) - 0.01, 0));
    posRef.current = clamped;
    setPos(clamped);
    showAt(clamped);
    if (opts.scroll !== false) scrollTo(clamped);
  }

  // Keep the playhead on the same moment when zooming.
  useEffect(() => { scrollTo(posRef.current); }, [pps, half, scrollTo]);

  function onScroll() {
    if (programmatic.current) return;
    const el = scroller.current!;
    if (playing) pause();
    const t = el.scrollLeft / pps;
    setTime(t, { scroll: false });
  }

  // Playback clock drives the timeline; the video follows it (and pauses on gaps).
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let current = -1;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const list = itemsRef.current;
      const end = total(list);
      let t = posRef.current + dt;
      if (t >= end) { t = end - 0.01; setPlaying(false); }
      const { index, local } = locate(list, t);
      const x = list[index];
      const v = video.current!;
      if (x.kind === "clip") {
        const want = x.start + local;
        if (index !== current || Math.abs(v.currentTime - want) > 0.25) v.currentTime = want;
        if (v.paused) void v.play().catch(() => {});
      } else if (!v.paused) v.pause();
      current = index;
      posRef.current = t;
      setPos(t);
      scrollTo(t);
      if (t < end - 0.02) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); video.current?.pause(); };
  }, [playing, scrollTo]);

  function play() {
    if (posRef.current >= len - 0.05) setTime(0);
    setPlaying(true);
  }
  function pause() { setPlaying(false); }

  useEffect(() => { if (video.current) video.current.volume = Math.min(1, volume / 100); }, [volume]);
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);

  function commit(next: Item[], nextSel: string | null = selId) {
    setHistory((h) => [...h.slice(-40), items]);
    setItems(next);
    setSelId(nextSel && next.some((x) => x.id === nextSel) ? nextSel : null);
  }

  function split() {
    pause();
    const next = splitAt(items, pos, newId);
    if (next === items) return toast(inGap ? "Move the playhead onto a clip to split" : "Too close to an edge to split", "error");
    commit(next, locate(next, pos + 0.01).index >= 0 ? next[locate(next, pos + 0.01).index].id : null);
    setCutFlash((n) => n + 1);
  }
  function remove() {
    if (selIndex < 0) return;
    pause();
    const wasGap = sel!.kind === "gap";
    if (!wasGap && items.filter((x) => x.kind === "clip").length < 2) return toast("Keep at least one clip", "error");
    const next = removeAt(items, selIndex, newId);
    commit(next, wasGap ? null : next[Math.min(selIndex, next.length - 1)]?.id ?? null);
    requestAnimationFrame(() => setTime(Math.min(posRef.current, total(next) - 0.01)));
  }
  function move(dir: -1 | 1) {
    const j = selIndex + dir;
    if (selIndex < 0 || j < 0 || j >= items.length) return;
    const next = [...items];
    [next[selIndex], next[j]] = [next[j], next[selIndex]];
    commit(next);
    requestAnimationFrame(() => setTime(offsetOf(next, j) + 0.01));
  }
  function undo() {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setItems(prev);
  }
  function reset() {
    commit([{ id: newId(), kind: "clip", start: 0, end: dur }], null);
    setVolume(100);
    requestAnimationFrame(() => setTime(0));
  }

  // Drag a white edge of the selected clip to trim it; the rest of the timeline ripples.
  function dragEdge(e: React.PointerEvent, edge: "start" | "end") {
    e.preventDefault();
    e.stopPropagation();
    pause();
    const i = selIndex;
    const x0 = e.clientX;
    const s0 = items[i];
    if (!s0 || s0.kind !== "clip") return;
    const before = items;
    let moved = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setTrimming({ id: s0.id, edge, shiftPx: 0, at: edge === "start" ? s0.start : s0.end });
    const onMove = (ev: PointerEvent) => {
      moved = true;
      const d = (ev.clientX - x0) / ppsRef.current;
      const s = edge === "start"
        ? { ...s0, start: Math.min(Math.max(0, s0.start + d), s0.end - MIN_SEG) }
        : { ...s0, end: Math.max(Math.min(dur, s0.end + d), s0.start + MIN_SEG) };
      setItems((list) => list.map((x, k) => (k === i ? s : x)));
      setTrimming({ id: s0.id, edge, shiftPx: edge === "start" ? (s.start - s0.start) * ppsRef.current : 0, at: edge === "start" ? s.start : s.end });
      if (video.current) video.current.currentTime = edge === "start" ? s.start : s.end - 0.04;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setTrimming(null);
      if (moved) setHistory((h) => [...h.slice(-40), before]);
      const list = itemsRef.current;
      // Zoom back in if the edit got much shorter than the view.
      const l = total(list);
      const width = scroller.current?.clientWidth ?? 320;
      if (l * ppsRef.current < width * 0.45) setPps(fitPps(l));
      const t = offsetOf(list, i) + (edge === "start" ? 0.01 : itemLen(list[i]) - 0.04);
      requestAnimationFrame(() => setTime(t));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async function save() {
    pause();
    setSaving(true);
    try {
      onSaved(await api<MediaDTO>(`/api/media/${m.id}`, {
        method: "POST",
        json: { segments: items.map((x) => (x.kind === "gap" ? { gap: x.len } : { start: x.start, end: x.end })), volume },
      }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const unchanged = items.length === 1 && items[0].kind === "clip" && items[0].start < 0.05 && items[0].end > dur - 0.05 && volume === 100;
  const tickStep = pps >= 60 ? 1 : pps >= 25 ? 2 : pps >= 12 ? 5 : 10;
  const tool = "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-muted transition-colors active:scale-95 active:bg-elev2 hover:bg-elev hover:text-ink disabled:opacity-30 disabled:active:scale-100";
  const strip_url = `/api/media/${m.id}/filmstrip`;

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/80" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Edit video"
        className="fixed inset-0 z-50 mx-auto flex w-full max-w-[560px] flex-col bg-bg sm:inset-y-6 sm:overflow-hidden sm:rounded-[28px] sm:border sm:border-line"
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

        {/* Viewer */}
        <div className="relative min-h-0 flex-1 px-4">
          <button
            type="button"
            onClick={() => (playing ? pause() : play())}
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
                if (Number.isFinite(d) && (!items.length || Math.abs(d - dur) > 0.05)) {
                  setDur(d);
                  setItems([{ id: newId(), kind: "clip", start: 0, end: d }]);
                }
              }}
            />
            {inGap && <span className="absolute inset-0 flex items-center justify-center bg-black text-[12px] text-faint">Gap · black</span>}
            <AnimatePresence>
              {!playing && (
                <motion.span className="absolute inset-0 flex items-center justify-center" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.2 }} transition={{ duration: 0.2 }}>
                  <span className="flex size-16 items-center justify-center rounded-full bg-black/55 backdrop-blur"><Play className="ml-1 size-7 fill-white" /></span>
                </motion.span>
              )}
            </AnimatePresence>
          </button>
          {saving && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-[13px] text-muted">
              <span className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" />
              Rendering your clip…
            </div>
          )}
        </div>

        {/* Transport */}
        <div className="flex items-center justify-between px-3 pt-2 text-[12.5px] text-muted">
          <div className="flex items-center">
            <button onClick={() => (playing ? pause() : play())} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
            </button>
            <button onClick={() => setMuted((x) => !x)} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label={muted ? "Sound on" : "Sound off"}>
              {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            </button>
          </div>
          {trimming ? (
            <span className="tabular rounded-full bg-white px-2.5 py-0.5 font-semibold text-black">
              {trimming.edge === "start" ? "Start" : "End"} {fmtTime(trimming.at)} · {fmtTime(len)}
            </span>
          ) : (
            <span className="tabular"><b className="text-ink">{fmtTime(pos)}</b> / {fmtTime(len)}</span>
          )}
          <div className="flex items-center">
            <button onClick={() => setPps((p) => Math.max(8, p / 1.5))} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label="Zoom out"><Minus className="size-4" /></button>
            <button onClick={() => setPps((p) => Math.min(160, p * 1.5))} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label="Zoom in"><Plus className="size-4" /></button>
          </div>
        </div>

        {/* Timeline: scrolls under a fixed centre playhead */}
        <div className="relative mt-1">
          <div
            ref={scroller}
            onScroll={onScroll}
            onPointerDown={() => playing && pause()}
            className="no-scrollbar overflow-x-auto overscroll-x-contain"
          >
            <div className="relative" style={{ width: len * pps + half * 2, paddingLeft: half, paddingRight: half }}>
              {/* ruler */}
              <div className="relative h-6">
                {Array.from({ length: Math.floor(len / tickStep) + 1 }, (_, k) => k * tickStep).map((t) => (
                  <span key={t} className="tabular absolute top-0 -translate-x-1/2 text-[10px] text-faint" style={{ left: t * pps }}>
                    {fmtTime(t).replace(/\.\d$/, "")}
                    <span className="absolute top-4 left-1/2 h-1.5 w-px bg-line-strong" />
                  </span>
                ))}
              </div>
              {/* track */}
              <div className="flex h-[60px] items-stretch" onClick={(e) => e.target === e.currentTarget && setSelId(null)}>
                <AnimatePresence initial={false}>
                  {items.map((x, i) => {
                    const w = itemLen(x) * pps;
                    const on = x.id === selId;
                    const shift = trimming?.id === x.id ? trimming.shiftPx : 0;
                    return (
                      <motion.div
                        key={x.id}
                        layout={trimming ? false : "position"}
                        transition={spring}
                        initial={{ opacity: 0, scaleY: 0.6 }}
                        animate={{ opacity: 1, scaleY: 1 }}
                        exit={{ opacity: 0, scaleY: 0.4 }}
                        onClick={(e) => { e.stopPropagation(); setSelId(on ? null : x.id); }}
                        className="relative shrink-0 overflow-visible"
                        style={{ width: w, marginLeft: (i ? 2 : 0) + shift }}
                      >
                        {x.kind === "clip" ? (
                          <div
                            className={`absolute inset-0 overflow-hidden rounded-[10px] bg-elev2 ${on ? "" : "brightness-90"}`}
                            style={strip && dur ? {
                              backgroundImage: `url(${strip_url})`,
                              backgroundRepeat: "no-repeat",
                              backgroundSize: `${dur * pps}px 100%`,
                              backgroundPosition: `${-x.start * pps}px 0`,
                            } : undefined}
                          >
                            {w > 44 && <span className="tabular absolute bottom-1 left-2 rounded bg-black/65 px-1 text-[10px] font-semibold">{fmtTime(itemLen(x))}</span>}
                          </div>
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center rounded-[10px] border border-dashed border-line-strong bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(255,255,255,0.05)_6px_12px)] text-[10.5px] font-semibold text-muted">
                            {w > 40 ? "Gap" : ""}
                          </div>
                        )}
                        {on && (
                          <div className="pointer-events-none absolute -inset-[3px] rounded-[12px] border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" />
                        )}
                        {on && x.kind === "clip" && (
                          <>
                            <span
                              onPointerDown={(e) => dragEdge(e, "start")}
                              aria-label="Trim start"
                              className="absolute -left-[22px] rounded-l-[12px] top-[-3px] bottom-[-3px] z-10 flex w-[22px] touch-none cursor-ew-resize items-center justify-center gap-[3px] bg-white text-black active:bg-accent"
                            >
                              <span className="h-5 w-[2px] rounded bg-black/60" /><span className="h-5 w-[2px] rounded bg-black/60" />
                            </span>
                            <span
                              onPointerDown={(e) => dragEdge(e, "end")}
                              aria-label="Trim end"
                              className="absolute -right-[22px] rounded-r-[12px] top-[-3px] bottom-[-3px] z-10 flex w-[22px] touch-none cursor-ew-resize items-center justify-center gap-[3px] bg-white text-black active:bg-accent"
                            >
                              <span className="h-5 w-[2px] rounded bg-black/60" /><span className="h-5 w-[2px] rounded bg-black/60" />
                            </span>
                          </>
                        )}
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
              <div className="h-3" />
            </div>
          </div>
          {/* fixed playhead */}
          <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 -translate-x-1/2">
            <div className="mx-auto mt-[18px] size-2.5 rounded-full bg-white shadow" />
            <div className="mx-auto h-[66px] w-[2px] rounded-full bg-white shadow-[0_0_6px_rgba(0,0,0,0.9)]" />
          </div>
          {/* split flash */}
          <AnimatePresence>
            {cutFlash > 0 && (
              <motion.div
                key={cutFlash}
                className="pointer-events-none absolute left-1/2 top-[22px] z-30 h-[64px] w-[3px] -translate-x-1/2 rounded-full bg-accent"
                initial={{ opacity: 1, scaleY: 0.2, boxShadow: "0 0 0 0 rgba(40,147,204,0.8)" }}
                animate={{ opacity: 0, scaleY: 1.15, boxShadow: "0 0 24px 8px rgba(40,147,204,0)" }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              />
            )}
          </AnimatePresence>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={strip_url} alt="" hidden onError={() => setStrip(false)} />
        </div>

        {/* Tools */}
        <div className="flex gap-1 px-3 pt-2">
          <button className={tool} onClick={split} disabled={inGap}><Scissors className="size-5" />Split</button>
          <button className={tool} onClick={remove} disabled={!sel}>
            <Trash2 className="size-5" />{sel?.kind === "gap" ? "Close gap" : "Delete"}
          </button>
          <button className={tool} onClick={() => move(-1)} disabled={selIndex <= 0}><ChevronLeft className="size-5" />Move</button>
          <button className={tool} onClick={() => move(1)} disabled={selIndex < 0 || selIndex >= items.length - 1}><ChevronRight className="size-5" />Move</button>
          <button className={tool} onClick={undo} disabled={!history.length}><Undo2 className="size-5" />Undo</button>
          <button className={tool} onClick={reset} disabled={unchanged}><RotateCcw className="size-5" />Reset</button>
        </div>

        <div className="mx-3 mt-2 mb-3 flex items-center gap-3 rounded-xl bg-surface px-3 py-0.5">
          <span className="w-[96px] shrink-0 text-[12.5px] text-muted">Original sound</span>
          <RangeSlider label="Original sound volume" value={[volume]} onChange={([v]) => setVolume(v)} min={0} max={200} step={5} />
          <span className="tabular w-11 shrink-0 text-right text-[12.5px] font-semibold">{volume}%</span>
        </div>
      </motion.div>
    </>
  );
}
