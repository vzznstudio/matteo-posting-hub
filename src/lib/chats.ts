import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { UPLOAD_DIR } from "./storage";

/** One entry of a chat: what was said, a tool call, or what the tool gave back. `sub` names the helper agent it belongs to. */
export type ChatItem = { t: "user" | "claude" | "tool" | "result"; at?: string; name?: string; text: string; error?: boolean; sub?: string };
export type Chat = { model?: string; startedAt?: string; endedAt?: string; items: ChatItem[] };

export const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX = 60_000_000; // unpacked
const unzip = promisify(gunzip);

// Not under a name that /media can serve: that route is public and only knows files with a Media row.
const chatFile = (sessionId: string) => path.join(UPLOAD_DIR, "chats", `${path.basename(sessionId)}.json.gz`);

export async function parseChat(gz: Buffer): Promise<Chat> {
  const c = JSON.parse((await unzip(gz, { maxOutputLength: MAX })).toString("utf8"));
  if (!c || !Array.isArray(c.items)) throw new Error("Not a chat");
  return c;
}

export async function saveChat(sessionId: string, gz: Buffer) {
  const file = chatFile(sessionId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, gz);
  await fs.rename(`${file}.tmp`, file);
}

export const readChat = (sessionId: string) => fs.readFile(chatFile(sessionId)).then(parseChat).catch(() => null);
