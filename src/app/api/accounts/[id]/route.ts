import { NextResponse } from "next/server";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

// Body: { profileUrl: string | null } — manual link for channels the APIs don't give one for.
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const raw = String((await req.json()).profileUrl ?? "").trim();
  if (raw && !/^https:\/\/[^\s]+$/i.test(raw)) {
    return NextResponse.json({ error: "Use a full link starting with https://" }, { status: 400 });
  }
  await db.account.update({ where: { id }, data: { profileUrl: raw || null } });
  return NextResponse.json({ ok: true });
}
