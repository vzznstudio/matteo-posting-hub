#!/usr/bin/env node
// Small client for the hub's agent API, used by the runner and by Claude inside a job.
// Reads HUB_URL and AGENT_TOKEN from the environment (the runner sets them from runner/.env).
//
//   node hub.mjs job <jobId>                         the job's full context (JSON)
//   node hub.mjs note <jobId> "<text>"               progress line on the panel; also keeps the job alive
//   node hub.mjs upload <file> [--reference]         upload a video/image; prints {"id","url"}. --reference = a source clip
//   node hub.mjs reference <file.json>               create/update a reference (see the API route for fields)
//   node hub.mjs known                               shortcodes of every reel the hub has ever had (skip these)
//   node hub.mjs result <jobId> <finds.json>          a research run's log of every reel it read
//   node hub.mjs status                              what the pipeline is doing: jobs, reels per group, research coverage
//   node hub.mjs tracker-url                         the read-only tracker connector's URL, to add in claude.ai (keep it private)
//   node hub.mjs post <jobId> <mediaId> [--caption-file f] [--title "t"]   send a generate job's video for approval
//   node hub.mjs carousel <jobId> <result.json>      a finished daily carousel: slides, captions, sources
//   node hub.mjs balance <jobId> <credits> [--need <quote>]   credits left on the job's Higgsfield account
//   node hub.mjs folder-plan <profile> <drive link> --every 5h [--start "2026-12-24 18:00"] [--only instagram,tiktok] [--caption-file f]
//                                                    a Drive folder of reels at a fixed interval: the plan only, books nothing
//   node hub.mjs book-folder <plan>                  book that plan, once a person said yes to it
//   node hub.mjs stop-folder <plan>                  stop it and take back the posts that haven't gone out
//   node hub.mjs folders                             every booked folder and how far it is
//   node hub.mjs done <jobId> ["<note>"]
//   node hub.mjs fail <jobId> "<reason>"
//   node hub.mjs defer <jobId> <minutes> "<reason>"
import fs from "node:fs";
import path from "node:path";

// From a plain Claude session (not a job), read HUB_URL and AGENT_TOKEN from runner/.env next to this file.
const ENV = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), ".env");
if ((!process.env.HUB_URL || !process.env.AGENT_TOKEN) && fs.existsSync(ENV)) {
  for (const line of fs.readFileSync(ENV, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const HUB = (process.env.HUB_URL || "").replace(/\/$/, "");
const TOKEN = process.env.AGENT_TOKEN || "";
if (!HUB || !TOKEN) { console.error("HUB_URL and AGENT_TOKEN must be set"); process.exit(1); }
const auth = { Authorization: `Bearer ${TOKEN}` };

export async function call(method, route, body) {
  const res = await fetch(HUB + route, {
    method,
    headers: { ...auth, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 500) }; }
  if (!res.ok) throw new Error(`${method} ${route} -> ${res.status}: ${json.error || text.slice(0, 300)}`);
  return json;
}

const TYPES = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

async function upload(file, source = "upload") {
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) throw new Error(`Unsupported file type: ${file}`);
  const q = new URLSearchParams({ name: path.basename(file), type, source });
  const res = await fetch(`${HUB}/api/agent/upload?${q}`, {
    method: "PUT", headers: { ...auth, "content-type": type, "content-length": String(fs.statSync(file).size) },
    body: fs.createReadStream(file), duplex: "half",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`upload -> ${res.status}: ${json.error || ""}`);
  return json;
}

const flag = (args, name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

async function main() {
  const [cmd, ...a] = process.argv.slice(2);
  let out;
  switch (cmd) {
    case "job": out = await call("GET", `/api/agent/jobs/${a[0]}`); break;
    case "note": out = await call("POST", `/api/agent/jobs/${a[0]}`, { note: a.slice(1).join(" ") }); break;
    case "upload": out = await upload(a[0], a.includes("--reference") ? "reference" : "upload"); break;
    case "reference": out = await call("POST", "/api/agent/references", JSON.parse(fs.readFileSync(a[0], "utf8"))); break;
    case "known": out = await call("GET", "/api/agent/references"); break;
    case "result": {
      const finds = JSON.parse(fs.readFileSync(a[1], "utf8"));
      out = await call("POST", `/api/agent/jobs/${a[0]}/result`, Array.isArray(finds) ? { finds } : finds);
      break;
    }
    // carousel <jobId> <result.json>: uploads both sets of slides and hands the finished carousel to the hub
    case "carousel": {
      const r = JSON.parse(fs.readFileSync(a[1], "utf8"));
      const slides = async (files) => { const ids = []; for (const f of files) ids.push((await upload(f, "carousel")).id); return ids; };
      const slidesEn = await slides(r.slidesEn), slidesIt = await slides(r.slidesIt);
      out = await call("POST", `/api/agent/jobs/${a[0]}/carousel`, { ...r, slidesEn, slidesIt });
      break;
    }
    case "status": out = await call("GET", "/api/agent/status"); break;
    case "tracker-url": {
      const { createHmac } = await import("node:crypto");
      out = { url: `${HUB}/api/mcp/${createHmac("sha256", TOKEN).update("tracker").digest("hex").slice(0, 40)}` };
      break;
    }
    case "post": {
      // In a runner job: no posting before the render was reviewed against its plan.
      const work = process.env.WORK_DIR || path.join(path.dirname(ENV), "work");
      const dir = process.env.JOB_ID === a[0] && fs.existsSync(work) ? fs.readdirSync(work).find((d) => d.endsWith(`-${a[0]}`)) : undefined;
      if (dir) {
        const open = (await import("./review-gate.mjs")).openReview(path.join(work, dir));
        if (open.length) throw new Error(`not posted, the review isn't finished:\n${open.join("\n")}`);
      }
      const capFile = flag(a, "--caption-file");
      out = await call("POST", `/api/agent/jobs/${a[0]}/post`, { mediaId: a[1], caption: capFile ? fs.readFileSync(capFile, "utf8") : "", title: flag(a, "--title") ?? "" });
      break;
    }
    // credits <jobId> <credits> <model> [--seconds 18] [--kind image] [--hf <higgsfield job id>] [--what "clip 1 of 2"] [--url <result url>]
    case "credits": out = await call("POST", "/api/agent/credits", { jobId: a[0], credits: Number(a[1]), model: a[2], seconds: flag(a, "--seconds"), kind: flag(a, "--kind"), hfJobId: flag(a, "--hf"), what: flag(a, "--what"), url: flag(a, "--url") }); break;
    // balance <jobId> <credits> [--need <quote>]: what is left on the job's Higgsfield account
    case "balance": out = await call("POST", `/api/agent/jobs/${a[0]}/balance`, { credits: Number(a[1]), need: Number(flag(a, "--need")) || undefined }); break;
    // render <jobId> <higgsfieldJobId> [what it is]  |  render <jobId> clear
    case "render": out = await call("POST", `/api/agent/jobs/${a[0]}`, { render: a[1] === "clear" ? null : { id: a[1], what: a.slice(2).join(" "), at: new Date().toISOString() } }); break;
    // caption <jobId> <caption.txt> [--title "..."]: a caption job's result
    case "caption": out = await call("POST", `/api/agent/jobs/${a[0]}/caption`, { caption: fs.readFileSync(a[1], "utf8"), title: flag(a, "--title") ?? "" }); break;
    // replace-media <postId> <mediaId>: swap the video of a scheduled post and schedule it again
    case "replace-media": out = await call("POST", `/api/agent/posts/${a[0]}/media`, { mediaId: a[1] }); break;
    // retry <postId> <accountId>: send one failed channel of a post again (the Queue's Retry button)
    case "retry": out = await call("POST", `/api/agent/posts/${a[0]}/retry`, { accountId: a[1] }); break;
    case "folder-plan": {
      const capFile = flag(a, "--caption-file");
      out = await call("POST", "/api/agent/batches", { profile: a[0], link: a[1], every: flag(a, "--every"), start: flag(a, "--start"), only: flag(a, "--only")?.split(","), caption: capFile ? fs.readFileSync(capFile, "utf8") : "" });
      break;
    }
    case "book-folder": out = await call("POST", `/api/agent/batches/${Number(a[0])}`, { action: "book" }); break;
    case "stop-folder": out = await call("POST", `/api/agent/batches/${Number(a[0])}`, { action: "stop" }); break;
    case "folders": out = await call("GET", "/api/agent/batches"); break;
    case "done": out = await call("POST", `/api/agent/jobs/${a[0]}`, { status: "done", ...(a[1] ? { note: a.slice(1).join(" ") } : {}) }); break;
    case "fail": out = await call("POST", `/api/agent/jobs/${a[0]}`, { status: "failed", error: a.slice(1).join(" ") || "failed" }); break;
    case "defer": out = await call("POST", `/api/agent/jobs/${a[0]}`, { status: "deferred", retryInMinutes: Number(a[1]) || 60, error: a.slice(2).join(" ") }); break;
    default:
      console.error("usage: hub.mjs job|note|upload|reference|post|render|credits|balance|caption|replace-media|retry|folder-plan|book-folder|stop-folder|folders|done|fail|defer ...");
      process.exit(1);
  }
  console.log(JSON.stringify(out));
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("hub.mjs")) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
