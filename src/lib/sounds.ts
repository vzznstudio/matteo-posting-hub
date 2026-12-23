// Pure rules for reel sounds.
const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The same song under another id: equal title and artist. */
export const sameSound = (a: { title: string; artist: string }, b: { title: string; artist: string }) => !!words(a.title) && words(a.title) === words(b.title) && words(a.artist) === words(b.artist);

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
