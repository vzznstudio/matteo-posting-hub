import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { finishCarousel } from "@/lib/carousels";

type Ctx = { params: Promise<{ id: string }> };

// A finished daily carousel, slides already uploaded. Body: see CarouselResult in lib/carouselPlan.ts.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  try {
    const r = await finishCarousel((await params).id, await req.json());
    return NextResponse.json({ ok: true, ...r, next: "Your work on this job is done: do not call done." });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
