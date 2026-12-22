import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fetchAccountLink } from "@/lib/accounts";
import { setAccountActive } from "@/lib/publish";

type Ctx = { params: Promise<{ id: string }> };

// Body: { active: boolean } — the on/off switch: posts skip an account that is off.
// Or { profileUrl: string | null } — manual link for channels the APIs don't give one for.
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json();
  if (typeof b.active === "boolean") {
    try {
      return NextResponse.json(await setAccountActive(id, b.active));
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  const raw = String(b.profileUrl ?? "").trim();
  if (raw && !/^https:\/\/[^\s]+$/i.test(raw)) {
    return NextResponse.json({ error: "Use a full link starting with https://" }, { status: 400 });
  }
  await db.account.update({ where: { id }, data: { profileUrl: raw || null } });
  return NextResponse.json({ ok: true });
}

// Fetch the link automatically from the account's provider (Postiz / Postforme / Postiz DB for Facebook).
export async function POST(_: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    return NextResponse.json({ url: await fetchAccountLink(id) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

// Remove an account the providers no longer serve. Connected accounts can't be deleted here.
export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  const a = await db.account.findUnique({ where: { id } });
  if (!a) return NextResponse.json({ ok: true });
  if (a.status === "connected") return NextResponse.json({ error: "Only disconnected accounts can be removed" }, { status: 400 });
  await db.account.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
