// One-track edit model for the timeline editor. Clips sit at absolute times, so moving,
// trimming or deleting leaves real gaps (rendered black + silent). Each clip remembers
// where it starts in the source file (`src`).
export type ClipAction = { id: string; start: number; end: number; src: number; effectId: "video"; selected?: boolean };
export type Segment = { start: number; end: number } | { gap: number };

export const MIN_LEN = 0.3;
export const len = (a: { start: number; end: number }) => a.end - a.start;
export const sorted = <T extends { start: number }>(xs: T[]) => [...xs].sort((a, b) => a.start - b.start);
export const timelineEnd = (xs: ClipAction[]) => xs.reduce((m, a) => Math.max(m, a.end), 0);

/** Clip under time t, if any. */
export const clipAt = (xs: ClipAction[], t: number) => xs.find((a) => t >= a.start && t < a.end) ?? null;

/** Would this placement stay inside the source file and not overlap another clip? */
export function validPlacement(xs: ClipAction[], id: string, start: number, end: number, src: number, duration: number) {
  if (start < -1e-6 || end - start < MIN_LEN - 1e-6 || src < -1e-6 || src + (end - start) > duration + 1e-3) return false;
  return !xs.some((b) => b.id !== id && start < b.end - 1e-6 && end > b.start + 1e-6);
}

/** Cut the clip under t into two; null if t is not inside a clip or too near an edge. */
export function splitAt(xs: ClipAction[], t: number, newId: () => string): ClipAction[] | null {
  const a = clipAt(xs, t);
  if (!a || t - a.start < MIN_LEN || a.end - t < MIN_LEN) return null;
  const left = { ...a, end: t, selected: false };
  const right: ClipAction = { id: newId(), effectId: "video", start: t, end: a.end, src: a.src + (t - a.start), selected: true };
  return sorted([...xs.filter((x) => x.id !== a.id), left, right]);
}

/** Slide every clip left so there are no gaps (ripple). */
export function closeGaps(xs: ClipAction[]): ClipAction[] {
  let t = 0;
  return sorted(xs).map((a) => {
    const moved = { ...a, start: t, end: t + len(a) };
    t = moved.end;
    return moved;
  });
}

/** Render list for the server: clips in time order, with gaps (incl. a leading one) between them. */
export function toSegments(xs: ClipAction[]): Segment[] {
  const out: Segment[] = [];
  let t = 0;
  for (const a of sorted(xs)) {
    if (a.start - t > 0.05) out.push({ gap: +(a.start - t).toFixed(3) });
    out.push({ start: +a.src.toFixed(3), end: +(a.src + len(a)).toFixed(3) });
    t = a.end;
  }
  return out;
}
