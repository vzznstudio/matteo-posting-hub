import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { deletePost, forgetPost, pushPost, retryFailed, unschedulePost } from "@/lib/publish";

type Ctx = { params: Promise<{ id: string }> };

const fail = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: 400 });

// Body: { scheduledAt?, enabled?, caption?, title?, targets?: {accountId, enabled}[], retry? }
// Any change to a live post is re-pushed to every platform. retry: true sends only the failed channels again, with the edits.
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json();
  const post = await db.post.findUnique({ where: { id } });
  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
  if (post.status === "published") return NextResponse.json({ error: "Already published" }, { status: 400 });

  const data: Record<string, unknown> = {};
  if (b.scheduledAt !== undefined) data.scheduledAt = b.scheduledAt ? new Date(b.scheduledAt) : null;
  if (typeof b.caption === "string") data.caption = b.caption.slice(0, 5000);
  if (typeof b.title === "string") data.title = b.title.slice(0, 100);
  if (typeof b.enabled === "boolean") data.enabled = b.enabled;
  await db.post.update({ where: { id }, data });
  if (Array.isArray(b.targets)) {
    for (const t of b.targets) {
      await db.postTarget.updateMany({ where: { postId: id, accountId: t.accountId }, data: { enabled: !!t.enabled } });
    }
  }

  try {
    const fresh = await db.post.findUniqueOrThrow({ where: { id } });
    if (b.retry) {
      await db.post.update({ where: { id }, data: { enabled: true } });
      return NextResponse.json(await retryFailed(id));
    }
    if (!fresh.enabled) {
      await unschedulePost(id);
      return NextResponse.json(await db.post.findUnique({ where: { id } }));
    }
    if (!fresh.scheduledAt) return NextResponse.json(fresh);
    return NextResponse.json(await pushPost(id, "schedule"));
  } catch (e) {
    return fail(e);
  }
}

// Publish now. Body { retry: true, accountId? } re-pushes only the failed targets instead.
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  try {
    await db.post.update({ where: { id }, data: { enabled: true } });
    if (b.retry) return NextResponse.json(await retryFailed(id, typeof b.accountId === "string" ? b.accountId : undefined));
    return NextResponse.json(await pushPost(id, "now"));
  } catch (e) {
    return fail(e);
  }
}

// ?local=1 removes the post from the hub only, leaving every platform alone.
export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    if (new URL(req.url).searchParams.get("local") === "1") await forgetPost(id);
    else await deletePost(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
