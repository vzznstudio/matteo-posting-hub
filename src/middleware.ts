import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";

// /api/upload is not matched at all (see its route: it checks the session itself).
// /api/agent is not matched either: the VPS runner uses a bearer token, checked in every route (lib/agent.ts).
// /api/mcp/<key> is the read-only tracker connector; its URL key is checked in the route (lib/tracker.ts).
// /api/manager is the system manager, with a key and a fixed list of actions of its own (lib/managerAuth.ts, lib/managerRules.ts).
// Public: login, media files (Postforme downloads them), static assets.
const PUBLIC = [/^\/login/, /^\/api\/login/, /^\/media\//, /^\/_next\//, /^\/favicon/, /^\/icon/];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (await verifySession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Signed out" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image|api/upload|api/agent/|api/mcp/|api/manager/).*)"] };
