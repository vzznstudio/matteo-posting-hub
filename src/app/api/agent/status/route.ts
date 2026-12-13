import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { pipelineStatus } from "@/lib/tracker";

// What the pipeline is doing, for any Claude session to answer "what's done?".
export async function GET(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  return NextResponse.json(await pipelineStatus());
}
