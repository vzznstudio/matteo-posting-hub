// Edit list for the video editor: segments of the source clip, in play order.
export type Seg = { id: string; start: number; end: number };

export const MIN_SEG = 0.3;
export const segLen = (s: Seg) => s.end - s.start;
export const total = (segs: Seg[]) => segs.reduce((t, s) => t + segLen(s), 0);

/** Edited-timeline time -> which segment and where in the source file. */
export function locate(segs: Seg[], t: number) {
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const len = segLen(segs[i]);
    if (t < acc + len || i === segs.length - 1) return { index: i, src: segs[i].start + Math.min(Math.max(t - acc, 0), len), offset: acc };
    acc += len;
  }
  return { index: 0, src: 0, offset: 0 };
}

/** Where segment i starts on the edited timeline. */
export const offsetOf = (segs: Seg[], i: number) => total(segs.slice(0, i));

/** Split the segment under edited time t. No-op when the cut would leave a sliver. */
export function splitAt(segs: Seg[], t: number, newId: () => string): Seg[] {
  const { index, src } = locate(segs, t);
  const s = segs[index];
  if (!s || src - s.start < MIN_SEG || s.end - src < MIN_SEG) return segs;
  return [...segs.slice(0, index), { ...s, end: src }, { id: newId(), start: src, end: s.end }, ...segs.slice(index + 1)];
}
