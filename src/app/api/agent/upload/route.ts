import { agentDenied } from "@/lib/agent";
import { receiveUpload } from "@/lib/receiveUpload";

// One file from the runner, streamed. Query: name, type, source=upload|reference|carousel.
// "reference" files are source clips for the Research page and stay out of the Gallery, and so do the slides of the daily carousels.
export async function PUT(req: Request) {
  const denied = await agentDenied(req);
  if (denied) return denied;
  const source = new URL(req.url).searchParams.get("source") ?? "";
  return receiveUpload(req, ["reference", "carousel"].includes(source) ? source : "upload");
}
