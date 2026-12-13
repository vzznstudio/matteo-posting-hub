import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { recordResearch } from "@/lib/jobs-db";

type Ctx = { params: Promise<{ id: string }> };

// A research run's findings. Body: { finds: [{ handle, code, views, likes, comments, postedAt, pinned }], accounts?: [...] }
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const b = await req.json();
  const finds = Array.isArray(b.finds) ? b.finds.slice(0, 5000) : [];
  try {
    await recordResearch((await params).id, { finds, accounts: Array.isArray(b.accounts) ? b.accounts.slice(0, 200) : [], at: new Date().toISOString() });
    return NextResponse.json({ ok: true, finds: finds.length });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
