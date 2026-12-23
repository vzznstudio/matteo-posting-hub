// Google Drive folders shared as "Anyone with the link", read without a Google login: the folder's public list page
// and the public download address. Pure parsing first, so it can be tested without the network.
export type DriveFile = { id: string; name: string };
export type DriveFolder = { name: string; videos: DriveFile[]; other: string[]; folders: string[] };

const VIDEO: Record<string, string> = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm" };
const ext = (name: string) => name.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() ?? "";
export const videoMime = (name: string) => VIDEO[ext(name)] ?? null;

/** The folder's id from any Drive folder link, or null. */
export function folderIdOf(link: string) {
  return link.match(/drive\.google\.com\/(?:drive\/(?:u\/\d+\/|mobile\/)?folders\/|embeddedfolderview\?(?:[^#]*&)?id=|open\?(?:[^#]*&)?id=)([-\w]{15,})/)?.[1] ?? null;
}

const text = (html: string) => html.replace(/<[^>]*>/g, "")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();

/** Reads the folder's list page. Reels come in name order, with 2 before 10. */
export function parseFolder(html: string): DriveFolder {
  const out: DriveFolder = { name: text(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""), videos: [], other: [], folders: [] };
  const seen = new Set<string>();
  for (const [, href, body] of html.matchAll(/<a\b[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const id = href.match(/\/(?:file\/d|folders|\w+\/d)\/([-\w]{15,})/)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = text(body.match(/<div[^>]*entry-title[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? body);
    if (/\/folders\//.test(href)) out.folders.push(name);
    else if (/\/file\/d\//.test(href) && videoMime(name)) out.videos.push({ id, name });
    else out.other.push(name);
  }
  out.videos.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
  return out;
}

const NOT_SHARED = 'Can\'t open this Drive folder. Share it as "Anyone with the link" and try again.';

export async function readFolder(folderId: string) {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${folderId}`, { signal: AbortSignal.timeout(30_000) });
  // A private folder answers with an error or sends the visitor to Google's sign-in page.
  if (!res.ok || (res.url && new URL(res.url).hostname === "accounts.google.com")) throw new Error(NOT_SHARED);
  return parseFolder(await res.text());
}

/** Why Google showed a page instead of the file. */
export const refusal = (html: string) => (/permission to download/i.test(html)
  ? 'Google Drive doesn\'t allow downloads of this file. In Drive: Share, the gear icon, switch on "Viewers and commenters can see the option to download, print, and copy"'
  : /quota|too many users|too often/i.test(html) ? "Google Drive stopped downloads of this file for now: it was downloaded too often. Try again tomorrow"
    : "Google Drive didn't give the file: it may not be shared with the link");

/** Opens a shared file for reading. "confirm" skips Google's "too large to scan for viruses" page. */
export async function openFile(id: string) {
  const res = await fetch(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, { signal: AbortSignal.timeout(20 * 60_000) });
  if (!res.ok || !res.body || /text\/html/i.test(res.headers.get("content-type") ?? "")) {
    throw new Error(refusal(res.ok ? await res.text().catch(() => "") : ""));
  }
  return { body: res.body, size: Number(res.headers.get("content-length")) || null };
}
