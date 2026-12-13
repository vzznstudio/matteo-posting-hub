import { NextResponse } from "next/server";
import { jobRows, logRows, pipelineStatus, referenceRows, researchFinds, trackerKeyOk } from "@/lib/tracker";

// The tracker: a read-only MCP connector (Streamable HTTP, stateless JSON) for Mohit's own claude.ai, so a
// private artifact can show the pipeline live. The URL key comes from `hub.mjs tracker-url` on the server.
// Nothing here writes, and it returns no secrets.
type Ctx = { params: Promise<{ key: string }> };

const s = (props: Record<string, object>) => ({ type: "object", properties: props, additionalProperties: false });
const TOOLS = [
  { name: "pipeline_status", description: "Overview: open and recent jobs (research, remakes) with notes and errors, reels per reference group and status, research coverage per group.", inputSchema: s({}), run: () => pipelineStatus() },
  {
    name: "jobs", description: "Jobs newest first: kind, status, group, slot, notes, errors, reels read (research), credits and renders (remakes).",
    inputSchema: s({ status: { type: "string", description: "queued, running, deferred, done, failed or cancelled" }, kind: { type: "string", description: "research or generate" }, limit: { type: "number" } }),
    run: (a: Record<string, unknown>) => jobRows(a as never),
  },
  {
    name: "references", description: "Reels in the hub newest first: reference group, status (pending, selected = this week, later, approved, rejected, cancelled), views, account, dates.",
    inputSchema: s({ group: { type: "string" }, status: { type: "string" }, limit: { type: "number" } }), run: (a: Record<string, unknown>) => referenceRows(a as never),
  },
  {
    name: "research_finds", description: "Every reel a research run read, most viewed first: the newest run, of a reference group if named.",
    inputSchema: s({ group: { type: "string" }, jobId: { type: "string" }, limit: { type: "number" } }), run: (a: Record<string, unknown>) => researchFinds(a as never),
  },
  {
    name: "logs", description: "The hub's log lines newest first (pipeline, posting, sync...).",
    inputSchema: s({ area: { type: "string", description: "e.g. pipeline" }, limit: { type: "number" } }), run: (a: Record<string, unknown>) => logRows(a as never),
  },
];

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handle(m: Rpc) {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: m.id ?? null, error: { code, message } });
  switch (m.method) {
    case "initialize":
      return ok({ protocolVersion: (m.params?.protocolVersion as string) || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "matteo-hub-tracker", version: "1.0.0" } });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === m.params?.name);
      if (!tool) return err(-32602, `Unknown tool ${String(m.params?.name)}`);
      try {
        const data = await tool.run((m.params?.arguments ?? {}) as Record<string, unknown>);
        const structured = Array.isArray(data) ? { rows: data } : data;
        return ok({ content: [{ type: "text", text: JSON.stringify(structured) }], structuredContent: structured });
      } catch (e) {
        return ok({ content: [{ type: "text", text: (e as Error).message }], isError: true });
      }
    }
    default:
      return err(-32601, `Method not found: ${m.method}`);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  if (!(await trackerKeyOk((await params).key))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let body: Rpc | Rpc[];
  try { body = await req.json(); } catch { return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 }); }
  const list = Array.isArray(body) ? body : [body];
  const replies = (await Promise.all(list.filter((m) => m.id !== undefined && m.id !== null).map(handle)));
  if (!replies.length) return new Response(null, { status: 202 }); // notifications only
  return NextResponse.json(Array.isArray(body) ? replies : replies[0]);
}

export async function GET() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
