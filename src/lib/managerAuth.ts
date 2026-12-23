import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSettings } from "./db";

/**
 * The system manager (Matteo's Claude chat on the VPS) has a key of its own: MANAGER_TOKEN, or else one derived from the
 * runner token, like the tracker's, so it needs no setting. It opens /api/manager only. Never accept it in agentDenied:
 * the runner's routes hand out jobs and references. The runner token is not accepted here either.
 */
export async function managerDenied(req: Request) {
  const runner = process.env.AGENT_TOKEN || (await getSettings()).agentToken || "";
  const token = process.env.MANAGER_TOKEN || (runner.length >= 32 ? createHmac("sha256", runner).update("manager").digest("hex") : "");
  if (token.length < 32) return NextResponse.json({ error: "No manager key set on the hub" }, { status: 503 });
  const got = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return NextResponse.json({ error: "Bad manager key" }, { status: 401 });
  return null;
}
