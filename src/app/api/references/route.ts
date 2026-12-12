import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";

// Add a reel by link. Body: { url, niche }. Claude watches it and writes the brief (a "brief" job).
export async function POST(req: Request) {
  const { url, niche } = await req.json();
  const u = String(url ?? "").trim();
  const shortcode = (u.match(/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p)\/([\w-]+)/) || [])[1];
  if (!/^https?:\/\//.test(u) || u.length > 500) return NextResponse.json({ error: "Paste a full link to the reel" }, { status: 400 });
  const n = String(niche ?? "").trim().toLowerCase();
  if (!n) return NextResponse.json({ error: "Pick a niche" }, { status: 400 });
  if (shortcode) {
    const dup = await db.reference.findUnique({ where: { shortcode } });
    if (dup) return NextResponse.json({ error: `Already added (${dup.status})` }, { status: 409 });
  }
  const ref = await db.reference.create({ data: { url: u, shortcode, niche: n, source: "link", status: "new" } });
  await db.job.create({ data: { kind: "brief", referenceId: ref.id } });
  await log("info", "pipeline", `Reel added by link for ${n}: ${u}`);
  return NextResponse.json(ref);
}
