import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { db } from "@/lib/db";
import { parseChat, saveChat, SESSION_ID, type Chat } from "@/lib/chats";

type Ctx = { params: Promise<{ id: string }> };
const date = (s?: string) => { const d = s ? new Date(s) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

// One Claude chat of a job, gzipped JSON from runner/chat.mjs. Query: session=<id>. Sending it again replaces it.
export async function PUT(req: Request, { params }: Ctx) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { id: jobId } = await params;
  const sessionId = new URL(req.url).searchParams.get("session") ?? "";
  if (!SESSION_ID.test(sessionId)) return NextResponse.json({ error: "Bad session id" }, { status: 400 });
  if (Number(req.headers.get("content-length") ?? 0) > 20_000_000) return NextResponse.json({ error: "Chat too large" }, { status: 413 });
  if (!(await db.job.findUnique({ where: { id: jobId }, select: { id: true } }))) return NextResponse.json({ error: "No such job" }, { status: 404 });
  const gz = Buffer.from(await req.arrayBuffer());
  let chat: Chat;
  try { chat = await parseChat(gz); } catch { return NextResponse.json({ error: "Not a gzipped chat" }, { status: 400 }); }
  await saveChat(sessionId, gz);
  const data = {
    jobId, model: String(chat.model ?? "").slice(0, 80), startedAt: date(chat.startedAt), endedAt: date(chat.endedAt),
    messages: chat.items.filter((i) => i.t === "claude" || i.t === "user").length,
  };
  await db.jobChat.upsert({ where: { sessionId }, create: { sessionId, ...data }, update: data });
  return NextResponse.json({ ok: true, items: chat.items.length });
}
