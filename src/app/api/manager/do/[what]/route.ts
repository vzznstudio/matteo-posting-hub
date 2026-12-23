import { NextResponse } from "next/server";
import { log } from "@/lib/log";
import { managerDenied } from "@/lib/managerAuth";
import { act, ReelError } from "@/lib/managerDo";
import { isDo, Refused } from "@/lib/managerRules";

// The system manager changes something from its fixed list (lib/managerRules.ts). Anything else is refused.
export async function POST(req: Request, { params }: { params: Promise<{ what: string }> }) {
  const denied = await managerDenied(req);
  if (denied) return denied;
  const { what } = await params;
  if (!isDo(what)) {
    await log("warn", "manager", `Refused: "${what.slice(0, 60)}" is not on the manager's list`);
    return NextResponse.json({ error: "Not on the manager's list" }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Send the details as JSON" }, { status: 400 });
  try {
    return NextResponse.json(await act(what, body));
  } catch (e) {
    const message = (e as Error).message;
    if (!(e instanceof Refused || e instanceof ReelError)) await log("error", "manager", `${what} failed: ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
