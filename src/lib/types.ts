// Client-safe shapes passed from server components to client components.
export type AccountDTO = {
  id: string;
  provider: string;
  platform: "instagram" | "facebook" | "youtube" | "tiktok" | string;
  name: string;
  handle: string | null;
  avatar: string | null;
  status: string;
  active: boolean; // switched on in Setup; off = posts skip it
  offPanel: boolean; // handled by another system: only shown greyed out in Setup
  profileUrl: string | null;
};

export type GroupDTO = {
  id: string; name: string; folderId: string | null; hidden: boolean; tiktokDraft: boolean; blendSound: boolean;
  niche: string | null; persona: string | null; character: string; accounts: AccountDTO[];
  mix: { rg: string; weight: number }[]; // share of the group's posts from each reference group (viral pipeline)
  sheets: { id: string; url: string }[]; sheetOn: boolean; // character reference images generations pick from while on
  outfitsUrl: string | null; // Pinterest link: outfits Claude dresses the character in
};
export type FolderDTO = { id: string; name: string; research?: boolean };

/** Where "open profile" goes. direct=false means it's a search, not the exact page. */
export function profileLink(a: Pick<AccountDTO, "platform" | "handle" | "name" | "profileUrl">): { url: string; direct: boolean } {
  if (a.profileUrl) return { url: a.profileUrl, direct: true };
  const h = (a.handle ?? "").replace(/^@/, "").trim();
  const q = encodeURIComponent(a.name);
  const valid = /^[A-Za-z0-9_.]+$/.test(h);
  switch (a.platform) {
    case "instagram":
      return valid ? { url: `https://www.instagram.com/${h}/`, direct: true } : { url: `https://www.instagram.com/explore/search/keyword/?q=${q}`, direct: false };
    case "youtube":
      return h ? { url: `https://www.youtube.com/@${encodeURIComponent(h)}`, direct: true } : { url: `https://www.youtube.com/results?search_query=${q}`, direct: false };
    case "tiktok":
      return valid ? { url: `https://www.tiktok.com/@${h}`, direct: true } : { url: `https://www.tiktok.com/search/user?q=${q}`, direct: false };
    default:
      return { url: `https://www.facebook.com/search/pages/?q=${q}`, direct: false };
  }
}

export type MediaDTO = {
  id: string;
  url: string;
  previewUrl: string; // light copy for watching in the panel (videos); the original is what gets posted
  mime: string;
  originalName: string;
  size: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  createdAt: string;
  trashedAt: string | null;
};

// audio_volume / video_volume: 0-100, passed to Postiz as Instagram music vs original sound levels.
export type Track = { id: string; title: string; artist: string; image: string; previewUrl?: string; audio_volume?: number; video_volume?: number; bake?: boolean };

export type TargetDTO = {
  accountId: string;
  enabled: boolean;
  status: string;
  error: string | null;
  url: string | null;
  story: { status: string; error: string | null } | null; // the Instagram story that follows the post
  account: AccountDTO;
};

export type PostDTO = {
  id: string;
  groupId: string | null;
  groupName: string | null;
  format: "reel" | "carousel";
  caption: string;
  title: string;
  music: Track | null;
  scheduledAt: string | null;
  enabled: boolean;
  status: string;
  media: MediaDTO[];
  targets: TargetDTO[];
  research: boolean; // made by the research pipeline (it remakes a reference reel), not posted by hand
  researchLabel: string | null; // "Week 1 · Day 1 · 14 Dec 2026": the autopilot week (from Mon 14 Dec 2026) and day it posts
};

/** A video's light preview copy (720p, made once on first request), for playing in the panel. */
export const previewUrl = (id: string, fileName: string, mime: string) => (mime.startsWith("video/") ? `/media/${id}.preview.mp4` : mediaUrl(id, fileName));

export const mediaUrl = (id: string, fileName: string) => {
  const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".")) : "";
  return `/media/${id}${ext}`;
};

export const PLATFORM_LABEL: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
};

/** Every list of accounts goes in this order. */
export const PLATFORM_ORDER = ["instagram", "facebook", "youtube", "tiktok"];

export const byPlatform = (a: { platform: string }, b: { platform: string }) => PLATFORM_ORDER.indexOf(a.platform) - PLATFORM_ORDER.indexOf(b.platform);

/** Videos uploaded before the 10MB middleware fix were cut at exactly 10 MiB. */
export const isCutOff = (m: { mime: string; size: number }) => m.mime.startsWith("video/") && m.size === 10485760;
