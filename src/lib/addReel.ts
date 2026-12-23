import { db } from "./db";
import { log } from "./log";
import { shortcodeOf } from "./pipeline";
import { syncQueues } from "./plan";

const PLACES = { review: "pending", week: "selected", later: "later" } as const;
const WHERE: Record<string, string> = { new: "to review", pending: "to review", selected: "in the pending queue", later: "saved for later", approved: "approved", rejected: "discarded", cancelled: "cancelled" };

export class ReelError extends Error { constructor(msg: string, public status: number) { super(msg); } }

/**
 * Add a reel by hand. place: "review" | "week" | "later".
 * No download or brief: it appears on Review like research finds, watched through Instagram's player.
 */
export async function addReel(url: unknown, niche: unknown, place: unknown) {
  const u = String(url ?? "").trim();
  const shortcode = shortcodeOf(u);
  if (!shortcode || u.length > 500) throw new ReelError("Paste the link of a reel or post", 400);
  const n = String(niche ?? "").trim().toLowerCase();
  if (!n || !(await db.referenceGroup.findUnique({ where: { name: n } }))) throw new ReelError("Pick a reference group", 400);
  const dup = await db.reference.findUnique({ where: { shortcode } });
  if (dup) throw new ReelError(`Already in the hub (${dup.niche}, ${WHERE[dup.status] ?? dup.status}). Nothing added.`, 409);
  const status = PLACES[place as keyof typeof PLACES] ?? "pending";
  const handle = u.match(/instagram\.com\/([\w.]+)\/(?:reel|reels|p)\//i)?.[1]?.toLowerCase() ?? null;
  const ref = await db.reference.create({
    data: { url: `https://www.instagram.com/reel/${shortcode}/`, shortcode, niche: n, handle, source: "link", status, decidedAt: status === "pending" ? null : new Date() },
  });
  await log("info", "pipeline", `Reel added by hand to ${n} (${place ?? "review"}): ${ref.url}`);
  if (status === "selected") await syncQueues();
  return ref;
}
