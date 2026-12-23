import { NextResponse } from "next/server";
import { managerDenied } from "@/lib/managerAuth";
import { isSee, Refused } from "@/lib/managerRules";
import { see } from "@/lib/managerSee";

// The system manager looks at something. Query: name (a profile, niche or id, where it takes one); folder-plan also takes link, every, start, only, caption. Reads only.
export async function GET(req: Request, { params }: { params: Promise<{ what: string }> }) {
  const denied = await managerDenied(req);
  if (denied) return denied;
  const { what } = await params;
  if (!isSee(what)) return NextResponse.json({ error: "Not on the manager's list" }, { status: 403 });
  try {
    return NextResponse.json(await see(what, Object.fromEntries(new URL(req.url).searchParams)));
  } catch (e) {
    if (e instanceof Refused) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
