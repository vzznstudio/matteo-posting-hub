import { NextResponse } from "next/server";
import { agentDenied } from "@/lib/agent";
import { claimJob, jobContext } from "@/lib/jobs-db";

// The runner asks for work. { job: null } when nothing is due.
export async function POST(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const { lane } = await req.json().catch(() => ({}));
  const job = await claimJob(lane === "carousel" ? "carousel" : "main");
  return NextResponse.json(job ? await jobContext(job.id) : { job: null });
}
