import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";

// Session ids the hub already has, so runner/chat.mjs --all sends only the missing ones.
export async function GET(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  return NextResponse.json({ sessions: (await db.jobChat.findMany({ select: { sessionId: true } })).map((c) => c.sessionId) });
}
