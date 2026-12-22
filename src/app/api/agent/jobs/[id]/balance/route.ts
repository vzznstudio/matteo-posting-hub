import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { reportBalance } from "@/lib/higgsfieldData";

type Ctx = { params: Promise<{ id: string }> };

// The credits left on the job's Higgsfield account, as Higgsfield says. Body: { credits, need? }.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const b = await req.json();
  const credits = Number(b.credits), need = Number(b.need) || undefined;
  if (b.credits === undefined || !Number.isFinite(credits) || credits < 0) return NextResponse.json({ error: "credits (a number) is required" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await reportBalance((await params).id, credits, need)) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}
