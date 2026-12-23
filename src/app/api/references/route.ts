import { NextResponse } from "next/server";
import { addReel, ReelError } from "@/lib/addReel";

// Add a reel by hand. Body: { url, niche, place: "review" | "week" | "later" }.
export async function POST(req: Request) {
  const { url, niche, place } = await req.json();
  try {
    return NextResponse.json(await addReel(url, niche, place));
  } catch (e) {
    if (e instanceof ReelError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
