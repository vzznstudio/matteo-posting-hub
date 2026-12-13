import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { recordResult } from "@/lib/jobs-db";

type Ctx = { params: Promise<{ id: string }> };

// What a job produced. Research: { finds: [{ handle, code, views, likes, comments, postedAt, pinned }], accounts? }.
// Generate: { model, duration, seed, prompt, imageRefs, costCredits, renders, continuity, caption }.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const b = await req.json();
  const body = Array.isArray(b.finds)
    ? { finds: b.finds.slice(0, 5000), accounts: Array.isArray(b.accounts) ? b.accounts.slice(0, 200) : [] }
    : b;
  if (JSON.stringify(body).length > 2_000_000) return NextResponse.json({ error: "Result too large" }, { status: 413 });
  try {
    await recordResult((await params).id, { ...body, at: new Date().toISOString() });
    return NextResponse.json({ ok: true, finds: Array.isArray(body.finds) ? body.finds.length : undefined });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
