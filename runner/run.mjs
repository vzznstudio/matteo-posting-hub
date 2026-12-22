#!/usr/bin/env node
// The runner: cron starts it every 5 minutes on the VPS. It asks the hub for one due job and, when
// there is one, runs a fresh headless Claude Code session for it (`claude -p`), with the job's
// instructions from prompts/<kind>.md. One job at a time (lock file). Claude reports progress and
// results itself through hub.mjs; this script only handles what Claude can't: a crash, a timeout,
// or a usage limit.
//
//   node runner/run.mjs            claim and run one due job
//   node runner/run.mjs --lane=carousel   the same for the daily carousels, beside the other jobs
//   node runner/run.mjs --check    test the hub connection and the claude command, run nothing
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sendChats } from "./chat.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
// runner/.env: HUB_URL, AGENT_TOKEN, optional CLAUDE_BIN, WORK_DIR
for (const line of fs.existsSync(path.join(DIR, ".env")) ? fs.readFileSync(path.join(DIR, ".env"), "utf8").split("\n") : []) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const HUB = (process.env.HUB_URL || "").replace(/\/$/, "");
const TOKEN = process.env.AGENT_TOKEN || "";
const CLAUDE = process.env.CLAUDE_BIN || "claude";
const WORK = process.env.WORK_DIR || path.join(DIR, "work");
// Two lanes, each with its own lock and cron line: "carousel" makes the daily carousels, "main" everything else.
const LANE = process.argv.includes("--lane=carousel") ? "carousel" : "main";
const LOCK = path.join(DIR, LANE === "main" ? ".lock" : `.lock-${LANE}`);
const TIMEOUT_MIN = { research: 150, brief: 40, generate: 120, caption: 20, carousel: 120, collect: 90 };
// Claude model per job kind; CLAUDE_MODEL in .env covers the rest.
const MODEL = { research: "claude-sonnet-5-5", generate: "claude-opus-5-5", caption: "claude-sonnet-5-5", carousel: "claude-opus-5-5", collect: "claude-sonnet-5-5" }; // finding: Sonnet; watching and prompt writing: Opus
// Pre-allowed tools: a headless run can't answer permission prompts, and root may not skip them.
const ALLOWED = (process.env.RUNNER_ALLOWED_TOOLS || "Bash Read Write Edit Glob Grep Skill Agent WebFetch TodoWrite mcp__claude_ai_Higgsfield").split(/\s+/).filter(Boolean);

// Matteo's two Higgsfield accounts are two connectors. A job sees only the one the hub gave it.
const HIGGSFIELD = { 1: "mcp__claude_ai_Higgsfield", 2: process.env.HIGGSFIELD_2 || "mcp__claude_ai_Higgsfield_MCP_2" };
const otherAccount = (ctx) => HIGGSFIELD[ctx.higgsfield?.account === 2 ? 1 : 2];
const allowed = (ctx) => (ctx.higgsfield?.account === 2 ? ALLOWED.map((t) => (t === HIGGSFIELD[1] ? HIGGSFIELD[2] : t)) : ALLOWED);

const log = (...a) => console.log(new Date().toISOString(), ...a);

async function call(method, route, body) {
  const res = await fetch(HUB + route, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${route} -> ${res.status}: ${json.error || ""}`);
  return json;
}

// A lock older than the longest job is left over from a crash.
function takeLock() {
  if (fs.existsSync(LOCK) && Date.now() - fs.statSync(LOCK).mtimeMs < 160 * 60_000) return false;
  fs.writeFileSync(LOCK, String(process.pid));
  return true;
}

function prompt(ctx, jobDir) {
  const kind = ctx.job.kind;
  const file = path.join(DIR, "prompts", `${kind}.md`);
  if (!fs.existsSync(file)) throw new Error(`No prompt for job kind "${kind}"`);
  fs.writeFileSync(path.join(jobDir, "context.json"), JSON.stringify(ctx, null, 2));
  return [
    fs.readFileSync(path.join(DIR, "prompts", "_common.md"), "utf8"),
    fs.readFileSync(file, "utf8"),
    `\n## This job\n\nJob id: ${ctx.job.id}\nWorking folder: ${jobDir}\nFull context: ${path.join(jobDir, "context.json")}\nHub client: node ${path.join(DIR, "hub.mjs")}\n${ctx.higgsfield ? `Higgsfield account: ${ctx.higgsfield.account} (tools starting with ${HIGGSFIELD[ctx.higgsfield.account]}__; the other account is off for this job)\n` : ""}`,
  ].join("\n\n");
}

// Claude's own messages when the plan's 5-hour or weekly limit is hit.
const LIMIT = /usage limit|limit reached|rate limit|reached your .* limit|hit your .* limit|out of usage|resets at|resets \d/i;

async function runJob(ctx) {
  const id = ctx.job.id;
  // A job picked up again (a slow render, a deferral) keeps its folder and the files in it.
  const old = fs.existsSync(WORK) ? fs.readdirSync(WORK).find((d) => d.endsWith(`-${id}`)) : undefined;
  const jobDir = path.join(WORK, old ?? `${new Date().toISOString().slice(0, 10)}-${ctx.job.kind}-${id}`);
  fs.mkdirSync(jobDir, { recursive: true });
  const text = prompt(ctx, jobDir);
  const minutes = TIMEOUT_MIN[ctx.job.kind] ?? 60;
  log(`job ${id} (${ctx.job.kind}) starting, timeout ${minutes} min`);
  const out = fs.openSync(path.join(jobDir, "claude.log"), "a");
  const args = ["-p", text, "--output-format", "text", "--allowedTools", ...allowed(ctx), "--disallowedTools", otherAccount(ctx), ...((MODEL[ctx.job.kind] || process.env.CLAUDE_MODEL) ? ["--model", MODEL[ctx.job.kind] || process.env.CLAUDE_MODEL] : [])];
  const child = spawn(CLAUDE, args, {
    cwd: jobDir, env: { ...process.env, HUB_URL: HUB, AGENT_TOKEN: TOKEN, JOB_ID: id }, stdio: ["ignore", out, out], detached: true,
  });
  const timer = setTimeout(() => { log(`job ${id} timed out`); try { process.kill(-child.pid, "SIGTERM"); } catch {} }, minutes * 60_000);
  // A claude that can't even start (not installed, not logged in) still ends the job, below.
  const code = await new Promise((r) => { child.on("close", r); child.on("error", (e) => { fs.appendFileSync(path.join(jobDir, "claude.log"), `\n${e.message}\n`); r(-1); }); });
  clearTimeout(timer);
  const tail = fs.readFileSync(path.join(jobDir, "claude.log"), "utf8").slice(-1500);
  // Claude marks the job done/failed itself. If it is still running here, the session ended without saying.
  const now = await call("GET", `/api/agent/jobs/${id}`).catch(() => null);
  if (now?.job && now.job.status === "running") {
    if (LIMIT.test(tail)) await call("POST", `/api/agent/jobs/${id}`, { status: "deferred", retryInMinutes: 60, error: "Claude usage limit reached; retrying in an hour" });
    else await call("POST", `/api/agent/jobs/${id}`, { status: "failed", error: `Claude ended (exit ${code}) without finishing. Last output: ${tail.slice(-600)}` });
  }
  log(`job ${id} finished, exit ${code}`);
  // The chat goes to the panel (Research > Pipeline > Chat). A failure here never touches the job.
  await sendChats({ hub: HUB, token: TOKEN, jobId: id, jobDir }).then((n) => log(`job ${id}: ${n} chat(s) sent to the hub`), (e) => log(`job ${id}: chat not sent: ${e.message}`));
}

async function main() {
  if (!HUB || !TOKEN) throw new Error("Set HUB_URL and AGENT_TOKEN in runner/.env");
  if (process.argv.includes("--check")) {
    const v = spawnSync(CLAUDE, ["--version"], { encoding: "utf8" });
    log("claude:", v.error ? `NOT FOUND (${v.error.message})` : v.stdout.trim());
    const res = await fetch(`${HUB}/api/agent/jobs/none`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    log("hub:", res.status === 404 ? "OK (token accepted)" : `answered ${res.status}`);
    return;
  }
  if (!takeLock()) return; // another job is still running
  try {
    const ctx = await call("POST", "/api/agent/claim", { lane: LANE });
    if (!ctx.job) return;
    await runJob(ctx);
  } finally {
    fs.rmSync(LOCK, { force: true });
  }
}

main().catch((e) => { log("runner error:", e.message); process.exit(1); });
