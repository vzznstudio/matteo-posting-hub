import { NextResponse } from "next/server";
import { db, getSettings } from "@/lib/db";
import { log } from "@/lib/log";
import { cleanHiggsfield } from "@/lib/higgsfield";

// Credits page: use the second Higgsfield account, or not. Body: { second: boolean }.
export async function PATCH(req: Request) {
  const { second } = await req.json();
  if (typeof second !== "boolean") return NextResponse.json({ error: "second must be true or false" }, { status: 400 });
  const c = { ...cleanHiggsfield((await getSettings()).higgsfield), second };
  await db.settings.update({ where: { id: 1 }, data: { higgsfield: c as never } });
  await log("info", "pipeline", `Second Higgsfield account turned ${second ? "on" : "off"}`);
  return NextResponse.json({ ok: true });
}
