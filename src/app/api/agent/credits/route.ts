import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";
import { accountOf } from "@/lib/higgsfieldData";

// Credits Claude spent on Higgsfield, one call per generation. Body: { jobId?, credits, model, kind?: "video"|"image",
// seconds?, what?, hfJobId?, url? (the generated file) }. The Higgsfield job id makes a repeated report count once.
export async function POST(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const b = await req.json();
  const credits = Number(b.credits);
  if (!Number.isFinite(credits) || credits < 0 || !b.model) return NextResponse.json({ error: "credits (a number) and model are required" }, { status: 400 });
  const job = b.jobId ? await db.job.findUnique({ where: { id: String(b.jobId) }, select: { id: true, groupId: true, payload: true } }) : null;
  const data = {
    jobId: job?.id ?? null, groupId: job?.groupId ?? (b.groupId ? String(b.groupId) : null),
    kind: b.kind === "image" ? "image" : "video", model: String(b.model).slice(0, 60),
    seconds: Number.isFinite(Number(b.seconds)) && b.seconds !== undefined ? Number(b.seconds) : null,
    credits, account: accountOf(job?.payload), what: String(b.what ?? "").slice(0, 200), hfJobId: b.hfJobId ? String(b.hfJobId).slice(0, 80) : null,
    url: typeof b.url === "string" && /^https:\/\//.test(b.url) ? b.url.slice(0, 1000) : null,
  };
  const row = data.hfJobId
    ? await db.creditUse.upsert({ where: { hfJobId: data.hfJobId }, create: data, update: data })
    : await db.creditUse.create({ data });
  return NextResponse.json({ ok: true, id: row.id });
}
