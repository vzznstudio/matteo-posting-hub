import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";

// Add a reel by link. Body: { url, niche, groupIds? }. Claude watches it and writes the brief (a "brief" job).
// groupIds: posting groups to approve it for as soon as the brief is in, without a second review.
export async function POST(req: Request) {
  const { url, niche, groupIds } = await req.json();
  const u = String(url ?? "").trim();
  const shortcode = (u.match(/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p)\/([\w-]+)/) || [])[1];
  if (!/^https?:\/\//.test(u) || u.length > 500) return NextResponse.json({ error: "Paste a full link to the reel" }, { status: 400 });
  const n = String(niche ?? "").trim().toLowerCase();
  if (!n) return NextResponse.json({ error: "Pick a niche" }, { status: 400 });
  if (shortcode) {
    const dup = await db.reference.findUnique({ where: { shortcode } });
    if (dup) return NextResponse.json({ error: `Already in the hub (${dup.status}). Find it on Review or in History.` }, { status: 409 });
  }
  const approvedFor = Array.isArray(groupIds) ? (await db.group.findMany({ where: { id: { in: groupIds.map(String) } }, select: { id: true } })).map((g) => g.id) : [];
  const ref = await db.reference.create({ data: { url: u, shortcode, niche: n, source: "link", status: "new", approvedFor } });
  await db.job.create({ data: { kind: "brief", referenceId: ref.id } });
  await log("info", "pipeline", `Reel added by link for ${n}: ${u}`);
  return NextResponse.json(ref);
}
