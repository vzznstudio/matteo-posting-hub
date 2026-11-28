import { NextResponse } from "next/server";
import { syncAccounts } from "@/lib/accounts";

// Refresh accounts from Postiz (IG/FB/YT) and Postforme (TikTok).
export async function POST() {
  return NextResponse.json(await syncAccounts());
}
