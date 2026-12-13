import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { shortcodeOf } from "@/lib/pipeline";

// Is this reel already in the hub? GET ?url=<reel link>
// -> { shortcode, reference: {...} | null, seen: { group, at, handle, views } | null }
// `seen`: a research run read it (it is in that run's log) without picking it.
export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url") ?? "";
  const shortcode = shortcodeOf(url);
  if (!shortcode) return NextResponse.json({ error: "That isn't a reel link. Paste the link of a reel or post." }, { status: 400 });
  const ref = await db.reference.findUnique({ where: { shortcode }, include: { jobs: { where: { kind: "generate" }, select: { status: true, groupId: true } } } });
  let seen = null;
  if (!ref) {
    // Research logs hold every reel read: find the latest run that read this one.
    const rows = await db.$queryRaw<{ payload: unknown; result: unknown; updatedAt: Date }[]>`
      SELECT payload, result, "updatedAt" FROM "Job"
      WHERE kind = 'research' AND result IS NOT NULL AND result::text LIKE ${`%"code": "${shortcode}"%`} OR (kind = 'research' AND result::text LIKE ${`%"code":"${shortcode}"%`})
      ORDER BY "updatedAt" DESC LIMIT 1`;
    const row = rows[0];
    if (row) {
      const f = ((row.result as { finds?: { code: string; handle: string; views: number }[] })?.finds ?? []).find((x) => x.code === shortcode);
      seen = { group: (row.payload as { referenceGroup?: string } | null)?.referenceGroup ?? null, at: row.updatedAt, handle: f?.handle ?? null, views: f?.views ?? null };
    }
  }
  return NextResponse.json({
    shortcode,
    reference: ref && {
      id: ref.id, num: ref.num, niche: ref.niche, status: ref.status, source: ref.source, views: ref.views, handle: ref.handle,
      createdAt: ref.createdAt, decidedAt: ref.decidedAt, hidden: !!ref.hiddenAt,
      videos: ref.jobs.length, made: ref.jobs.filter((j) => j.status === "done").length,
    },
    seen,
  });
}
