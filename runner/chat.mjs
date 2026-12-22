#!/usr/bin/env node
// Sends the Claude chat of a job to the hub, where the panel shows it behind the login.
// Claude Code saves every session as ~/.claude/projects/<folder>/<session>.jsonl; the folder name is the
// session's working folder with everything but letters and digits as "-". The full file stays on the server.
// What is sent is the readable part: no images, long tool output cut, secrets replaced.
//
//   node runner/chat.mjs --all        send every job chat the hub does not have yet
//   node runner/chat.mjs --all --dry  only say what would be sent
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
const CUT = { user: 30_000, claude: 30_000, tool: 4_000, result: 4_000 };

export const projectFolder = (dir) => dir.replace(/[^a-zA-Z0-9]/g, "-");

const HIDDEN = "[hidden]";
const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, `$1 ${HIDDEN}`],
  [/\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*)/g, HIDDEN],
  [/(\/api\/(?:mcp|deploy)\/)[\w-]{12,}/g, `$1${HIDDEN}`],
  [/(\w+:\/\/[^\s:/@]*:)[^\s@/]+@/g, `$1${HIDDEN}@`],
  [/(\b(?:sessionid|csrftoken|ds_user_id|datr|sid_tt|sessionid_ss)\b["']?\s*[=:\t]\s*["']?)[^\s"';,]+/gi, `$1${HIDDEN}`],
  // NAME_TOKEN=..., "password": "...", --api-key ... : the value only.
  [/((?:[\w-]*(?:password|passwd|secret|token|api[ _-]?key|access[ _-]?key|private[ _-]?key))["']?\s*[=:]\s*["']?)(?!\[hidden\])[^\s"',;&})]{8,}/gi, `$1${HIDDEN}`],
  // A key with no name beside it: long hex, or a long run mixing capitals, small letters and digits. (Session and job ids are not hidden.)
  [/\b[0-9a-f]{40,}\b/gi, HIDDEN],
  [/(?<![\w-])(?=[\w-]*[a-z])(?=[\w-]*[A-Z])(?=[\w-]*\d)[\w-]{32,}/g, HIDDEN],
];
export function redact(text, known = []) {
  let s = text;
  for (const k of known) s = s.split(k).join(HIDDEN);
  for (const [re, to] of RULES) s = s.replace(re, to);
  return s;
}

/** Values in runner/.env that must never leave the server. */
export function envSecrets(file = path.join(DIR, ".env")) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").map((l) => l.match(/^\s*(\w*(?:TOKEN|KEY|SECRET|PASS)\w*)\s*=\s*(.*?)\s*$/)?.[2]?.replace(/^["']|["']$/g, "")).filter((v) => v && v.length >= 8);
}

const plain = (content) => (typeof content === "string" ? content : Array.isArray(content)
  ? content.map((b) => (b?.type === "text" ? b.text : b?.type === "image" ? "[image]" : b?.type === "document" ? "[document]" : "")).filter(Boolean).join("\n") : "");

/** The readable part of a session file. */
export function readable(jsonl, { known = [], sub } = {}) {
  const items = [];
  let model = "", startedAt, endedAt;
  const add = (t, at, text, more = {}) => {
    // Redact before cutting, so a cut can't leave half a secret that no longer looks like one.
    const s = redact(String(text ?? ""), known).trim();
    if (!s && t !== "tool") return;
    items.push({ t, at, ...more, ...(sub ? { sub } : {}), text: s.length > CUT[t] ? `${s.slice(0, CUT[t])}\n[cut: ${s.length - CUT[t]} more characters, in the full file on the server]` : s });
  };
  for (const line of jsonl.split("\n")) {
    if (!line) continue;
    let d; try { d = JSON.parse(line); } catch { continue; } // a line cut off by a crash
    if ((d.type !== "user" && d.type !== "assistant") || !d.message) continue;
    const at = d.timestamp, c = d.message.content;
    if (at) { startedAt ??= at; endedAt = at; }
    if (d.type === "assistant") {
      if (d.message.model && d.message.model !== "<synthetic>") model = d.message.model;
      for (const b of Array.isArray(c) ? c : [{ type: "text", text: c }]) {
        if (b.type === "text") add("claude", at, b.text);
        else if (b.type === "tool_use") add("tool", at, typeof b.input?.command === "string" ? b.input.command : JSON.stringify(b.input ?? {}, null, 1), { name: b.name });
      }
    } else if (typeof c === "string") add("user", at, c);
    else for (const b of c ?? []) {
      if (b.type === "tool_result") add("result", at, plain(b.content), b.is_error ? { error: true } : {});
      else add("user", at, plain([b]));
    }
  }
  return { model, startedAt, endedAt, items };
}

function chatOf(file, known) {
  const chat = readable(fs.readFileSync(file, "utf8"), { known });
  // Helper agents started inside the session keep their own files next to it.
  const subs = path.join(file.replace(/\.jsonl$/, ""), "subagents");
  if (fs.existsSync(subs)) for (const f of fs.readdirSync(subs).filter((x) => x.endsWith(".jsonl")).sort()) {
    chat.items.push(...readable(fs.readFileSync(path.join(subs, f), "utf8"), { known, sub: f.replace(/\.jsonl$/, "") }).items);
  }
  return chat;
}

async function send({ hub, token, jobId, file, known }) {
  const chat = chatOf(file, known);
  if (!chat.items.length) return false;
  const res = await fetch(`${hub}/api/agent/jobs/${jobId}/chats?session=${path.basename(file, ".jsonl")}`, {
    method: "PUT", headers: { Authorization: `Bearer ${token}`, "content-type": "application/gzip" }, body: gzipSync(JSON.stringify(chat)),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`chat -> ${res.status}: ${(await res.json().catch(() => ({}))).error ?? ""}`);
  return true;
}

const sessions = (folder) => (fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => /^[0-9a-f-]{36}\.jsonl$/.test(f)).map((f) => path.join(folder, f)) : []);

/** Every chat of one job (a job picked up again has several). Returns how many were sent. */
export async function sendChats({ hub, token, jobId, jobDir }) {
  const known = [token, ...envSecrets()];
  let n = 0;
  for (const file of sessions(path.join(PROJECTS, projectFolder(jobDir)))) if (await send({ hub, token, jobId, file, known })) n++;
  return n;
}

async function main() {
  const env = Object.fromEntries(fs.readFileSync(path.join(DIR, ".env"), "utf8").split("\n").map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]));
  const hub = (env.HUB_URL || "").replace(/\/$/, ""), token = env.AGENT_TOKEN || "", work = env.WORK_DIR || path.join(DIR, "work");
  const dry = process.argv.includes("--dry"), known = [token, ...envSecrets()];
  const have = dry ? new Set() : new Set((await (await fetch(`${hub}/api/agent/chats`, { headers: { Authorization: `Bearer ${token}` } })).json()).sessions);
  const prefix = projectFolder(work) + "-";
  let sent = 0, skipped = 0, failed = 0, bytes = 0;
  for (const d of fs.readdirSync(PROJECTS).filter((x) => x.startsWith(prefix))) {
    const jobId = d.split("-").pop();
    for (const file of sessions(path.join(PROJECTS, d))) {
      if (have.has(path.basename(file, ".jsonl"))) { skipped++; continue; }
      try {
        if (dry) { bytes += gzipSync(JSON.stringify(chatOf(file, known))).length; sent++; }
        else if (await send({ hub, token, jobId, file, known })) sent++;
      } catch (e) { failed++; console.log(`${jobId}: ${e.message}`); }
    }
  }
  console.log(`${dry ? "would send" : "sent"} ${sent}, already there ${skipped}, failed ${failed}${dry ? `, ${(bytes / 1e6).toFixed(1)} MB` : ""}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--all")) main().catch((e) => { console.error(e.message); process.exit(1); });
  else console.log("Usage: node chat.mjs --all [--dry]");
}
