import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { searchSounds } from "@/lib/reelSounds";

// Instagram reel-sound search through Postiz (other creators' reel audio). Query: accountId (an Instagram
// account), q (empty = trending). Only sounds with a playable preview are returned.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const account = await db.account.findUnique({ where: { id: q.get("accountId") || "" } });
  if (!account || account.platform !== "instagram" || account.provider !== "postiz") {
    return NextResponse.json({ error: "Music needs an Instagram account in this group" }, { status: 400 });
  }
  try {
    return NextResponse.json({ tracks: await searchSounds(account, q.get("q") || "") });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
