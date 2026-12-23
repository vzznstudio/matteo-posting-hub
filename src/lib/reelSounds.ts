import "server-only";
// Instagram sounds through Postiz, for the Create page and the system manager.
import { postiz } from "./postiz";
import { isPreviewHost, namedFirst } from "./sounds";
import type { Track } from "./types";

type Account = { externalId: string; name: string };
/** original_sound = other creators' reel audio. music = songs, of which only lesser-known ones come with a clip. */
type Kind = "original_sound" | "music";

async function ask(account: Account, q: string, kind: Kind): Promise<Track[]> {
  const res = await postiz.audioSearch(account.externalId, q, kind).catch((e: Error) => ({ msg: e.message, output: undefined }));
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

/** Reel sounds with a clip to play and mix; an empty search is Instagram's trending list. Popular songs are barely in "music", so reels only. */
export const searchSounds = async (account: Account, q: string) => (await ask(account, q, "original_sound")).filter((t) => t.previewUrl);

/**
 * What the manager picks from: sounds that can be mixed in (`usable`) and, without a search, the names of the songs trending now.
 * Instagram gives no clip for those songs, but creators' reels often carry one: search the name.
 */
export async function soundChoices(account: Account, q: string) {
  const [reels, songs] = await Promise.all([ask(account, q, "original_sound"), ask(account, q, "music").catch(() => [])]);
  const withClip = (t: Track) => isPreviewHost(t.previewUrl);
  return {
    usable: [...namedFirst(reels.filter(withClip)), ...songs.filter(withClip)],
    trendingSongs: q ? [] : songs.map((t) => `${t.title} (${t.artist})`),
  };
}
