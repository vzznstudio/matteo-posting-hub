import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { retryFailed } from "@/lib/publish";

type Ctx = { params: Promise<{ id: string }> };

// The Queue's Retry button for one failed channel. Body: { accountId }. Channels that went out are never sent again.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { accountId } = await req.json();
  if (typeof accountId !== "string" || !accountId) return NextResponse.json({ error: "accountId is required" }, { status: 400 });
  try {
    return NextResponse.json(await retryFailed((await params).id, accountId));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
