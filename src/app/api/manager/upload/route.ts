import { NextResponse } from "next/server";
import { managerDenied } from "@/lib/managerAuth";
import { receiveUpload } from "@/lib/receiveUpload";

const MAX = 500 * 1024 * 1024;

// A finished ad from the system manager, streamed. Query: name, type. It shows in the Gallery.
export async function PUT(req: Request) {
  const denied = await managerDenied(req);
  if (denied) return denied;
  const size = Number(req.headers.get("content-length"));
  if (!size || size > MAX) return NextResponse.json({ error: "Files up to 500 MB" }, { status: 413 });
  return receiveUpload(req, "upload");
}
