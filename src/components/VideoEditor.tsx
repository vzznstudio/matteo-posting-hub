"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Timeline, type TimelineState } from "@xzdarcy/react-timeline-editor";
import "@xzdarcy/react-timeline-editor/dist/react-timeline-editor.css";
import { AlignHorizontalJustifyStart, Minus, Pause, Play, Plus, RotateCcw, Scissors, SkipBack, Trash2, Undo2, Volume2, VolumeX } from "lucide-react";
import type { MediaDTO } from "@/lib/types";
import { clipAt, closeGaps, len, splitAt, timelineEnd, toSegments, validPlacement, type ClipAction } from "@/lib/cliptrack";
import { api, Button, fmtTime, RangeSlider, useEscape, useToast } from "./ui";

const newId = () => Math.random().toString(36).slice(2, 10);
const EFFECTS = { video: { id: "video", name: "Video" } };
const ROW = "video";

/**
 * Timeline video editor on @xzdarcy/react-timeline-editor (MIT): drag the playhead, drag clips
 * around, trim either end, split at the playhead, delete (leaves a gap) and close gaps.
 * Plays the edit live; the server (ffmpeg) renders it as a new file and keeps the original.
 */
export function VideoEditor({ m, onClose, onSaved }: { m: MediaDTO; onClose: () => void; onSaved: (n: MediaDTO) => void }) {
  const toast = useToast();
  useEscape(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const tl = useRef<TimelineState>(null);
  const box = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(m.duration ?? 0);
  const [actions, setActions] = useState<ClipAction[]>(() => (m.duration ? [{ id: newId(), effectId: "video", start: 0, end: m.duration, src: 0 }] : []));
  const [history, setHistory] = useState<ClipAction[][]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [pps, setPps] = useState(40); // pixels per second
  const [saving, setSaving] = useState(false);
  const [strip, setStrip] = useState(true);

  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const playingRef = useRef(false);
  const resizeFrom = useRef<ClipAction | null>(null);
  const end = timelineEnd(actions);
  const inGap = actions.length > 0 && !clipAt(actions, pos);
  const sel = actions.find((a) => a.id === selId) ?? null;

  // Ruler: pick a tick size that keeps labels apart, then px per tick follows the zoom.
  const scale = pps >= 60 ? 1 : pps >= 25 ? 2 : pps >= 12 ? 5 : 10;
  const editorData = useMemo(() => [{ id: ROW, actions: actions.map((a) => ({ ...a, selected: a.id === selId })) }], [actions, selId]);

  function fit(l: number) {
    const w = (box.current?.clientWidth ?? 340) - 40;
    setPps(Math.min(200, Math.max(6, (w * 0.9) / Math.max(l, 0.5))));
  }
  useEffect(() => { if (dur) fit(dur); }, [dur]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Show the frame at timeline time t; keep the video playing inside clips, black in gaps. */
  function show(t: number) {
    const v = video.current;
    if (!v) return;
    const a = clipAt(actionsRef.current, t);
    if (!a) { if (!v.paused) v.pause(); return; }
    const want = a.src + (t - a.start);
    if (!playingRef.current || Math.abs(v.currentTime - want) > 0.25) v.currentTime = want;
    if (playingRef.current && v.paused) void v.play().catch(() => {});
  }

  // Engine events drive the preview.
  useEffect(() => {
    const st = tl.current;
    if (!st) return;
    const onTime = ({ time }: { time: number }) => { setPos(time); show(time); };
    const onPlay = () => { playingRef.current = true; setPlaying(true); show(st.getTime()); };
    const onStop = () => { playingRef.current = false; setPlaying(false); video.current?.pause(); };
    st.listener.on("setTimeByTick", onTime);
    st.listener.on("afterSetTime", onTime);
    st.listener.on("play", onPlay);
    st.listener.on("paused", onStop);
    st.listener.on("ended", onStop);
    return () => {
      st.listener.off("setTimeByTick", onTime);
      st.listener.off("afterSetTime", onTime);
      st.listener.off("play", onPlay);
      st.listener.off("paused", onStop);
      st.listener.off("ended", onStop);
    };
  }, [dur]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (video.current) video.current.volume = Math.min(1, volume / 100); }, [volume]);
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);

  function togglePlay() {
    const st = tl.current;
    if (!st) return;
    if (st.isPlaying) return st.pause();
    if (st.getTime() >= end - 0.05) st.setTime(0);
    st.play({ autoEnd: true });
  }
  function seek(t: number) {
    tl.current?.setTime(Math.max(0, Math.min(t, end)));
  }

  function commit(next: ClipAction[], nextSel: string | null = selId) {
    setHistory((h) => [...h.slice(-50), actions]);
    setActions(next);
    setSelId(nextSel && next.some((a) => a.id === nextSel) ? nextSel : null);
  }

  function split() {
    tl.current?.pause();
    const t = tl.current?.getTime() ?? pos;
    const next = splitAt(actions, t, newId);
    if (!next) return toast(clipAt(actions, t) ? "Too close to the edge of a clip to split" : "Put the playhead on a clip to split", "error");
    commit(next, next.find((a) => a.start === t)?.id ?? null);
  }
  function remove() {
    if (!sel) return toast("Tap a clip first", "error");
    if (actions.length < 2) return toast("Keep at least one clip", "error");
    commit(actions.filter((a) => a.id !== sel.id), null); // leaves a gap where it was
  }
  function ripple() {
    commit(closeGaps(actions));
    requestAnimationFrame(() => seek(0));
  }
  function undo() {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setActions(prev);
  }
  function reset() {
    commit([{ id: newId(), effectId: "video", start: 0, end: dur, src: 0 }], null);
    setVolume(100);
    requestAnimationFrame(() => seek(0));
  }

  async function save() {
    tl.current?.pause();
    setSaving(true);
    try {
      onSaved(await api<MediaDTO>(`/api/media/${m.id}`, { method: "POST", json: { segments: toSegments(actions), volume } }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const unchanged = actions.length === 1 && actions[0].start < 0.05 && actions[0].src < 0.05 && len(actions[0]) > dur - 0.05 && volume === 100;
  const gaps = toSegments(actions).some((s) => "gap" in s);
  const tool = "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-muted transition-colors active:scale-95 active:bg-elev2 hover:bg-elev hover:text-ink disabled:opacity-30 disabled:active:scale-100";
  const stripUrl = `/api/media/${m.id}/filmstrip`;

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/80" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Edit video"
        className="fixed inset-0 z-50 mx-auto flex w-full max-w-[760px] flex-col bg-bg sm:inset-y-6 sm:overflow-hidden sm:rounded-[28px] sm:border sm:border-line"
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <header className="flex items-center justify-between gap-2 px-3 py-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <div className="text-[15px] font-semibold">Edit video</div>
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={saving || unchanged || !end}>
            {saving ? "Saving…" : "Save copy"}
          </Button>
        </header>

        {/* Viewer */}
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
                if (Number.isFinite(d) && (!actions.length || Math.abs(d - dur) > 0.05)) {
                  setDur(d);
                  setActions([{ id: newId(), effectId: "video", start: 0, end: d, src: 0 }]);
                }
              }}
            />
            {inGap && <span className="absolute inset-0 flex items-center justify-center bg-black text-[12px] text-faint">Gap · black</span>}
            {!playing && (
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-16 items-center justify-center rounded-full bg-black/55 backdrop-blur"><Play className="ml-1 size-7 fill-white" /></span>
              </span>
            )}
          </button>
          {saving && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-[13px] text-muted">
              <span className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" />
              Rendering your clip…
            </div>
          )}
        </div>

        {/* Transport */}
        <div className="flex items-center justify-between px-2 pt-2 text-[12.5px] text-muted">
          <div className="flex items-center">
            <button onClick={() => seek(0)} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label="Back to start"><SkipBack className="size-5" /></button>
            <button onClick={togglePlay} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
            </button>
            <button onClick={() => setMuted((x) => !x)} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label={muted ? "Sound on" : "Sound off"}>
              {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            </button>
          </div>
          <span className="tabular"><b className="text-ink">{fmtTime(pos)}</b> / {fmtTime(end)}</span>
          <div className="flex items-center">
            <button onClick={() => setPps((p) => Math.max(6, p / 1.5))} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label="Zoom out"><Minus className="size-4" /></button>
            <button onClick={() => setPps((p) => Math.min(200, p * 1.5))} className="flex size-11 items-center justify-center rounded-full hover:bg-elev" aria-label="Zoom in"><Plus className="size-4" /></button>
          </div>
        </div>

        {/* Timeline */}
        <div className="hub-timeline px-2">
          {dur > 0 && (
            <Timeline
              ref={tl}
              editorData={editorData}
              effects={EFFECTS}
              scale={scale}
              scaleWidth={pps * scale}
              scaleSplitCount={scale === 1 ? 10 : 5}
              startLeft={14}
              rowHeight={64}
              minScaleCount={Math.ceil(dur / scale) + 2}
              autoScroll
              dragLine
              style={{ width: "100%", height: 124 }}
              getScaleRender={(s) => <span className="tabular">{fmtTime(s).replace(/\.\d$/, "")}</span>}
              onChange={(rows) => {
                const next = (rows[0]?.actions ?? []) as ClipAction[];
                const from = resizeFrom.current;
                resizeFrom.current = null;
                setHistory((h) => [...h.slice(-50), actionsRef.current]);
                setActions(next.map((a) => {
                  // A left-edge trim moves where the clip starts in the source file too.
                  if (from && a.id === from.id) return { ...a, src: from.src + (a.start - from.start), selected: undefined };
                  return { ...a, selected: undefined };
                }));
              }}
              onActionMoving={({ action, start, end: e }) => validPlacement(actionsRef.current, action.id, start, e, (action as ClipAction).src, dur)}
              onActionResizeStart={({ action }) => {
                tl.current?.pause();
                resizeFrom.current = actionsRef.current.find((a) => a.id === action.id) ?? null;
                setSelId(action.id);
              }}
              onActionResizing={({ action, start, end: e, dir }) => {
                const from = resizeFrom.current ?? (action as ClipAction);
                const src = dir === "left" ? from.src + (start - from.start) : from.src;
                const ok = validPlacement(actionsRef.current, action.id, start, e, src, dur);
                if (ok && video.current) video.current.currentTime = dir === "left" ? src : src + (e - start) - 0.04;
                return ok;
              }}
              onActionMoveStart={({ action }) => { tl.current?.pause(); setSelId(action.id); }}
              // Row clicks also fire for clicks on a clip: select whatever clip is under the time.
              onClickRow={(_, { time }) => { setSelId(clipAt(actionsRef.current, time)?.id ?? null); seek(time); }}
              onCursorDragStart={() => tl.current?.pause()}
              getActionRender={(action) => {
                const a = action as ClipAction;
                const on = a.id === selId;
                return (
                  <div
                    className={`relative h-full overflow-hidden rounded-[8px] bg-elev2 ${on ? "outline outline-[3px] -outline-offset-[3px] outline-white" : ""}`}
                    style={strip ? {
                      backgroundImage: `url(${stripUrl})`,
                      backgroundRepeat: "no-repeat",
                      backgroundSize: `${dur * pps}px 100%`,
                      backgroundPosition: `${-a.src * pps}px 0`,
                    } : undefined}
                  >
                    {len(a) * pps > 44 && <span className="tabular absolute bottom-1 left-3 rounded bg-black/70 px-1 text-[10px] font-semibold">{fmtTime(len(a))}</span>}
                  </div>
                );
              }}
            />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={stripUrl} alt="" hidden onError={() => setStrip(false)} />
        </div>

        {/* Tools */}
        <div className="flex gap-1 px-3 pt-1">
          <button className={tool} onClick={split}><Scissors className="size-5" />Split</button>
          <button className={tool} onClick={remove} disabled={!sel}><Trash2 className="size-5" />Delete</button>
          <button className={tool} onClick={ripple} disabled={!gaps}><AlignHorizontalJustifyStart className="size-5" />Close gaps</button>
          <button className={tool} onClick={undo} disabled={!history.length}><Undo2 className="size-5" />Undo</button>
          <button className={tool} onClick={reset} disabled={unchanged}><RotateCcw className="size-5" />Reset</button>
        </div>

        <div className="mx-3 mt-2 mb-1 flex items-center gap-3 rounded-xl bg-surface px-3 py-0.5">
          <span className="w-[96px] shrink-0 text-[12.5px] text-muted">Original sound</span>
          <RangeSlider label="Original sound volume" value={[volume]} onChange={([v]) => setVolume(v)} min={0} max={200} step={5} />
          <span className="tabular w-11 shrink-0 text-right text-[12.5px] font-semibold">{volume}%</span>
        </div>
        <p className="px-4 pb-3 text-center text-[11.5px] text-faint">
          Drag the playhead or tap the ruler to move. Drag a clip to move it, drag its edges to trim. Saves a new clip.
        </p>
      </motion.div>
    </>
  );
}
