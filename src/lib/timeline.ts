// Edit list for the video editor, in play order: pieces of the source clip, and gaps (black + silence).
export type Clip = { id: string; kind: "clip"; start: number; end: number };
export type Gap = { id: string; kind: "gap"; len: number };
export type Item = Clip | Gap;

export const MIN_SEG = 0.3;
export const itemLen = (x: Item) => (x.kind === "gap" ? x.len : x.end - x.start);
export const total = (items: Item[]) => items.reduce((t, x) => t + itemLen(x), 0);
export const offsetOf = (items: Item[], i: number) => total(items.slice(0, i));

/** Edited-timeline time -> item index, time inside it, and the item's own start on the timeline. */
export function locate(items: Item[], t: number) {
  let acc = 0;
  for (let i = 0; i < items.length; i++) {
    const len = itemLen(items[i]);
    if (t < acc + len || i === items.length - 1) return { index: i, local: Math.min(Math.max(t - acc, 0), len), offset: acc };
    acc += len;
  }
  return { index: 0, local: 0, offset: 0 };
}

/** Split the clip under time t into two. No-op on gaps or when a piece would be a sliver. */
export function splitAt(items: Item[], t: number, newId: () => string): Item[] {
  const { index, local } = locate(items, t);
  const x = items[index];
  if (!x || x.kind !== "clip" || local < MIN_SEG || itemLen(x) - local < MIN_SEG) return items;
  const cut = x.start + local;
  return [...items.slice(0, index), { ...x, end: cut }, { id: newId(), kind: "clip", start: cut, end: x.end }, ...items.slice(index + 1)];
}

/** Delete like a phone editor: a clip leaves a gap (merged with gaps next to it); deleting a gap closes it. */
export function removeAt(items: Item[], i: number, newId: () => string): Item[] {
  const x = items[i];
  if (!x) return items;
  if (x.kind === "gap") return items.filter((_, j) => j !== i);
  let len = itemLen(x);
  let from = i;
  let to = i;
  if (items[i - 1]?.kind === "gap") { len += itemLen(items[i - 1]); from--; }
  if (items[i + 1]?.kind === "gap") { len += itemLen(items[i + 1]); to++; }
  const gap: Gap = { id: newId(), kind: "gap", len };
  return [...items.slice(0, from), gap, ...items.slice(to + 1)];
}
