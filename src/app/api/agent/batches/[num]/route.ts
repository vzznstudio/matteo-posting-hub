import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { bookFolder, stopFolder } from "@/lib/driveBatch";

type Ctx = { params: Promise<{ num: string }> };

// Body: { action: "book" } once a person said yes to the plan, or { action: "stop" } to take back what hasn't gone out.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const num = Number((await params).num);
  try {
    const { action } = await req.json();
    if (action === "book") return NextResponse.json(await bookFolder(num));
    if (action === "stop") return NextResponse.json(await stopFolder(num));
    return NextResponse.json({ error: 'action must be "book" or "stop"' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
