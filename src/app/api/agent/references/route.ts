import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";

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
    if (existing.status === "approved") delete clean.status; // never knock an approved reel back to review
    return NextResponse.json(await db.reference.update({ where: { id: existing.id }, data: clean }));
  }
  if (!clean.url || !clean.niche) return NextResponse.json({ error: "url and niche are required" }, { status: 400 });
  return NextResponse.json(await db.reference.create({ data: { ...(clean as { url: string; niche: string }), status: (clean.status as string) ?? "pending" } }));
}
