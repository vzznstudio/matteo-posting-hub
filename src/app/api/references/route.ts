import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { shortcodeOf } from "@/lib/pipeline";
import { syncQueues } from "@/lib/plan";

const PLACES = { review: "pending", week: "selected", later: "later" } as const;
const WHERE: Record<string, string> = { new: "to review", pending: "to review", selected: "in the pending queue", later: "saved for later", approved: "approved", rejected: "discarded", cancelled: "cancelled" };

// Add a reel by hand. Body: { url, niche, place: "review" | "week" | "later" }.
// No download or brief: it appears on Review like research finds, watched through Instagram's player.
export async function POST(req: Request) {
  const { url, niche, place } = await req.json();
  const u = String(url ?? "").trim();
  const shortcode = shortcodeOf(u);
  if (!shortcode || u.length > 500) return NextResponse.json({ error: "Paste the link of a reel or post" }, { status: 400 });
  const n = String(niche ?? "").trim().toLowerCase();
  if (!n || !(await db.referenceGroup.findUnique({ where: { name: n } }))) return NextResponse.json({ error: "Pick a reference group" }, { status: 400 });
  const dup = await db.reference.findUnique({ where: { shortcode } });
  if (dup) return NextResponse.json({ error: `Already in the hub (${dup.niche}, ${WHERE[dup.status] ?? dup.status}). Nothing added.` }, { status: 409 });
  const status = PLACES[place as keyof typeof PLACES] ?? "pending";
  const handle = u.match(/instagram\.com\/([\w.]+)\/(?:reel|reels|p)\//i)?.[1]?.toLowerCase() ?? null;
  const ref = await db.reference.create({
    data: { url: `https://www.instagram.com/reel/${shortcode}/`, shortcode, niche: n, handle, source: "link", status, decidedAt: status === "pending" ? null : new Date() },
  });
  await log("info", "pipeline", `Reel added by hand to ${n} (${place ?? "review"}): ${ref.url}`);
  if (status === "selected") await syncQueues();
  return NextResponse.json(ref);
}
