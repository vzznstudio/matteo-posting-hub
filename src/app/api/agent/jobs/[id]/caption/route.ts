import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { finishCaption } from "@/lib/jobs-db";

type Ctx = { params: Promise<{ id: string }> };

// A caption job's result. Body: { caption, title }. Fills only what the post is missing and re-sends it.
export async function POST(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { id } = await params;
  const b = await req.json();
  try {
    return NextResponse.json(await finishCaption(id, { caption: typeof b.caption === "string" ? b.caption : undefined, title: typeof b.title === "string" ? b.title : undefined }));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
