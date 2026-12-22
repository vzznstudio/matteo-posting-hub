import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db, getSettings } from "@/lib/db";
import { approveReference } from "@/lib/jobs-db";
import { autoPlace } from "@/lib/pipeline";
import { syncQueues } from "@/lib/plan";

const num = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

// Create or update a reference. Body: { id? | url, niche, shortcode?, handle?, views?, medianViews?, multiple?,
// likes?, postedAt?, caption?, summary?, brief?, score?, clipMediaId?, thumbMediaId?, source?, status? }
// Matched by id, then shortcode, so research can re-send the same reel without duplicating it.
export async function POST(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const b = await req.json();
  const shortcode = text(b.shortcode, 40) || (String(b.url ?? "").match(/\/(?:reel|reels|p)\/([\w-]+)/) || [])[1];
  const data = {
    niche: text(b.niche, 40)?.toLowerCase(), url: text(b.url, 500), shortcode, handle: text(b.handle, 60),
    views: num(b.views), medianViews: num(b.medianViews), multiple: num(b.multiple), likes: num(b.likes),
    postedAt: b.postedAt ? new Date(b.postedAt) : undefined, caption: text(b.caption, 2000), summary: text(b.summary, 1000),
    brief: text(b.brief, 60000), score: num(b.score), clipMediaId: text(b.clipMediaId, 40), thumbMediaId: text(b.thumbMediaId, 40),
    source: ["scout", "link", "repost"].includes(b.source) ? b.source : undefined,
    status: ["new", "pending", "rejected"].includes(b.status) ? b.status : undefined,
  };
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
  const existing = b.id
    ? await db.reference.findUnique({ where: { id: String(b.id) } })
    : shortcode ? await db.reference.findUnique({ where: { shortcode } }) : null;
  if (existing) {
    // Seen before: only its numbers refresh. A decided reel (approved or rejected) never comes back to review.
    if (existing.status !== "new") delete clean.status;
    const updated = await db.reference.update({ where: { id: existing.id }, data: clean });
    // Added by link with characters already picked: approve it the moment its brief is in.
    if (existing.status === "new" && updated.status === "pending" && existing.approvedFor.length) await approveReference(existing.id, existing.approvedFor);
    return NextResponse.json(updated);
  }
  if (!clean.url || !clean.niche) return NextResponse.json({ error: "url and niche are required" }, { status: 400 });
  const found = clean as { url: string; niche: string; views?: number; score?: number };
  let status = (clean.status as string) ?? "pending";
  // On autopilot nothing waits for a person: a find goes into the pending queue, or is kept for later.
  if (status === "pending" && (await getSettings()).autopilot) status = autoPlace(found);
  const created = await db.reference.create({ data: { ...found, status } });
  if (status === "selected") await syncQueues();
  return NextResponse.json(created);
}

// Every reel the hub has ever had, so research skips them before watching. { shortcodes: string[] }
export async function GET(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const rows = await db.reference.findMany({ where: { shortcode: { not: null } }, select: { shortcode: true } });
  return NextResponse.json({ shortcodes: rows.map((r) => r.shortcode) });
}
