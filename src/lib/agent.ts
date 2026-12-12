import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSettings } from "./db";

/**
 * The runner on the VPS authenticates with `Authorization: Bearer <token>`. The token is the
 * AGENT_TOKEN env var, or else Settings.agentToken in the database (no Easypanel change needed).
 * /api/agent is kept out of the session middleware (uploads must not be cut at 10 MB), so every
 * route calls this first. Returns a response to send back when the token is wrong, or null when fine.
 */
export async function agentDenied(req: Request) {
  const token = process.env.AGENT_TOKEN || (await getSettings()).agentToken || "";
  if (token.length < 32) return NextResponse.json({ error: "No runner token set on the hub" }, { status: 503 });
  const got = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return NextResponse.json({ error: "Bad agent token" }, { status: 401 });
  return null;
}
