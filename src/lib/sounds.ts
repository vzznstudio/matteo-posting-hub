// Pure rules for reel sounds.
/** "Original audio" is a sound nobody named, often someone talking: those go last. */
const unnamed = (title: string) => !title.trim() || /^(original (audio|sound)|audio originale|untitled)$/i.test(title.trim());
export const namedFirst = <T extends { title: string }>(all: T[]) => [...all.filter((t) => !unnamed(t.title)), ...all.filter((t) => unnamed(t.title))];

/** Clips are only fetched from Instagram's own file servers. */
export function isPreviewHost(url: string | undefined) {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname);
  } catch { return false; }
}

/** A volume in percent, or the default. */
export function volume(v: unknown, d: number) {
  const n = v === undefined || v === null || v === "" ? d : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
}
