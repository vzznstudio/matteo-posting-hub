import "server-only";
// Instagram reel sounds through Postiz (other creators' reel audio), for the Create page and the system manager.
import { postiz } from "./postiz";
import { isPreviewHost, sameSound } from "./sounds";
import type { Track } from "./types";

type Account = { externalId: string; name: string };

async function ask(account: Account, q: string): Promise<Track[]> {
  // Reel sounds only: Instagram's "music" search barely covers popular songs.
  const res = await postiz.audioSearch(account.externalId, q, "original_sound").catch((e: Error) => ({ msg: e.message, output: undefined }));
  if (res.msg) {
    throw new Error(/expired token|disconnected/i.test(res.msg)
      ? `${account.name}'s Instagram connection has expired. Reconnect it in Postiz, then press Refresh in Setup.`
      : res.msg);
  }
  const raw = Array.isArray(res.output) ? res.output : ((res.output as { data?: unknown[] })?.data ?? []);
  return (raw as Record<string, unknown>[])
    .map((t) => ({
      id: String(t.id ?? t.audio_id ?? ""),
      title: String(t.title ?? t.name ?? "Untitled"),
      artist: String(t.artist ?? t.display_artist ?? t.artist_name ?? t.ig_username ?? ""),
      image: String(t.image || t.cover_artwork_uri || t.thumbnail || t.profile_picture_url || ""),
      previewUrl: String(t.previewUrl ?? t.preview_url ?? ""),
    }))
    .filter((t) => t.id);
}

/** Sounds with a clip to play and mix. An empty search is Instagram's trending list, which comes without clips. */
export const searchSounds = async (account: Account, q: string) => (await ask(account, q)).filter((t) => t.previewUrl);

const TRENDING = 12;
/** What is trending now, most popular first, each with its clip: Instagram gives those for searches only, so each one is searched by name. */
export async function trendingSounds(account: Account) {
  const list = (await ask(account, "")).slice(0, TRENDING);
  const found = await Promise.all(list.map(async (t) => {
    if (t.previewUrl) return t;
    const hits = await searchSounds(account, `${t.title} ${t.artist}`.trim()).catch(() => []);
    return hits.find((h) => h.id === t.id) ?? hits.find((h) => sameSound(h, t)) ?? null;
  }));
  return found.filter((t): t is Track => !!t && isPreviewHost(t.previewUrl));
}
