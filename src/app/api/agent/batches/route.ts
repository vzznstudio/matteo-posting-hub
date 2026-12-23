import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { folderStatus, planFolder } from "@/lib/driveBatch";

// Drive folders booked at a fixed interval. GET: every booked folder and how far it is.
export async function GET(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  return NextResponse.json(await folderStatus());
}

// Body: { profile, link, every: "5h", start?: "2026-12-24 18:00", only?: ["instagram"], caption? } -> a plan. Books nothing.
export async function POST(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await planFolder(await req.json()));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
