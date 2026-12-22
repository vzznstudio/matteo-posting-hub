import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { resendGroupTikTok } from "@/lib/publish";

type Ctx = { params: Promise<{ id: string }> };

// Body: { name?, accountIds? } — accountIds is the full ordered membership.
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { name, accountIds, folderId, tiktokDraft, blendSound, niche, persona, character, sheets, sheetOn, outfitsUrl } = await req.json();
  const before = await db.group.findUnique({ where: { id }, select: { tiktokDraft: true, sheets: true } });
  // Character references: the full ordered list of reference images (uploaded with source "sheet").
  let sheetIds: string[] | undefined;
  if (Array.isArray(sheets)) {
    sheetIds = [...new Set(sheets.filter((s): s is string => typeof s === "string"))].slice(0, 20);
    const found = await db.media.count({ where: { id: { in: sheetIds }, source: "sheet", trashedAt: null } });
    if (found !== sheetIds.length) return NextResponse.json({ error: "A character reference image is missing. Upload it again." }, { status: 400 });
  }
  // Outfit ideas: a Pinterest link, or "" to clear it.
  if (typeof outfitsUrl === "string" && outfitsUrl.trim() && !/^https:\/\/([a-z]{2,3}\.)?pinterest\.[a-z.]+\/\S+$/i.test(outfitsUrl.trim()) && !/^https:\/\/pin\.it\/\S+$/i.test(outfitsUrl.trim())) {
    return NextResponse.json({ error: "Paste a Pinterest link (a pin or a board)" }, { status: 400 });
  }
  if (folderId && !(await db.folder.findUnique({ where: { id: folderId } }))) {
    return NextResponse.json({ error: "That folder no longer exists" }, { status: 400 });
  }
  // One account belongs to one group.
  if (Array.isArray(accountIds) && accountIds.length) {
    const locked = await db.account.findFirst({ where: { id: { in: accountIds }, offPanel: true }, select: { name: true } });
    if (locked) return NextResponse.json({ error: `${locked.name} is handled by another system, so it can't join a group here` }, { status: 400 });
    const clash = await db.groupAccount.findFirst({
      where: { accountId: { in: accountIds }, groupId: { not: id } },
      include: { account: true, group: true },
    });
    if (clash) {
      return NextResponse.json({ error: `${clash.account.name} is already in "${clash.group.name}". Remove it there first.` }, { status: 409 });
    }
  }
  await db.$transaction(async (tx) => {
    if (folderId !== undefined) await tx.group.update({ where: { id }, data: { folderId: folderId || null } });
    if (typeof tiktokDraft === "boolean") await tx.group.update({ where: { id }, data: { tiktokDraft } });
    if (typeof blendSound === "boolean") await tx.group.update({ where: { id }, data: { blendSound } });
    // Viral pipeline: niche picks which references the group remakes, persona is its approval tag.
    const tag = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().slice(0, 40) || null : undefined);
    const n = tag(niche);
    if (n !== undefined) await tx.group.update({ where: { id }, data: { niche: n } });
    if (n) await tx.referenceGroup.upsert({ where: { name: n }, update: {}, create: { name: n } });
    if (tag(persona) !== undefined) await tx.group.update({ where: { id }, data: { persona: tag(persona) } });
    if (sheetIds) await tx.group.update({ where: { id }, data: { sheets: sheetIds, ...(sheetIds.length ? {} : { sheetOn: false }) } });
    if (typeof sheetOn === "boolean") await tx.group.update({ where: { id }, data: { sheetOn } });
    if (typeof outfitsUrl === "string") await tx.group.update({ where: { id }, data: { outfitsUrl: outfitsUrl.trim().slice(0, 500) || null } });
    if (typeof character === "string") await tx.group.update({ where: { id }, data: { character: character.trim().slice(0, 2000) } });
    if (typeof name === "string" && name.trim()) {
      await tx.group.update({ where: { id }, data: { name: name.trim().slice(0, 60) } });
    }
    if (Array.isArray(accountIds)) {
      await tx.groupAccount.deleteMany({ where: { groupId: id } });
      await tx.groupAccount.createMany({
        data: accountIds.map((accountId: string, position: number) => ({ groupId: id, accountId, position })),
      });
    }
  });
  // A removed sheet goes to the bin; the nightly cleanup deletes it after the purge window.
  const removed = sheetIds && before ? before.sheets.filter((s) => !sheetIds.includes(s)) : [];
  if (removed.length) await db.media.updateMany({ where: { id: { in: removed }, source: "sheet" }, data: { trashedAt: new Date() } });
  // Draft mode changed: upcoming TikTok posts already on Postforme must be re-sent with the new setting.
  let resent = 0;
  if (typeof tiktokDraft === "boolean" && before && before.tiktokDraft !== tiktokDraft) {
    resent = await resendGroupTikTok(id);
    await log("info", "tiktok", `Group TikTok draft mode turned ${tiktokDraft ? "on" : "off"}; re-sent ${resent} upcoming TikTok post${resent === 1 ? "" : "s"}`);
  }
  return NextResponse.json({ ok: true, resent });
}

export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  await db.group.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
