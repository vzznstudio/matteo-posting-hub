import { NextResponse } from "next/server";
import { createPost, PostError } from "@/lib/createPost";

// Body: { groupId, format, caption, title, music, mediaIds[], scheduledAt|null, mode: "schedule"|"now"|"draft", excludedAccountIds[] }
export async function POST(req: Request) {
  const b = await req.json();
  try {
    return NextResponse.json(await createPost(b));
  } catch (e) {
    const id = e instanceof PostError ? e.id : undefined;
    return NextResponse.json({ error: (e as Error).message, ...(id ? { id } : {}) }, { status: 400 });
  }
}
