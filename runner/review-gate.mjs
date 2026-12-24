// Used by `hub.mjs post`: a remake is only posted when its render was really reviewed against its shot plan.
//   node review-gate.mjs <job folder>    what is still open
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** What is missing in a job folder; empty when the video may be posted. */
export function openReview(dir) {
  const at = (...p) => path.join(dir, ...p), json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  const ctx = json(at("context.json"));
  if (ctx?.job?.kind !== "generate" || ctx.job.payload?.model) return []; // a video on another model may continue from an old prompt without a plan
  const plan = json(at("plan.json"));
  if (!Array.isArray(plan?.shots)) return ["no plan.json in the job folder (references/plan.md)"];
  const out = [];
  for (const c of [...new Set(plan.shots.map((s) => s.clip ?? 1))]) {
    const md = at("review", `clip${c}.md`);
    if (!fs.existsSync(md)) { out.push(`clip ${c}: no review/clip${c}.md (plan.mjs review plan.json --clip ${c}), then go through it`); continue; }
    const text = fs.readFileSync(md, "utf8"), open = text.match(/^- \[ \]/gm)?.length ?? 0, wrong = text.match(/^- \[!\]/gm)?.length ?? 0;
    if (open) out.push(`clip ${c}: ${open} rows in review/clip${c}.md not looked at: [x] is right, [!] is wrong`);
    const rows = [...text.matchAll(/^- \[[x!]\] .*$/gm)].map((m) => m[0]), saw = rows.map((r) => r.split(/ -> ?/).slice(1).join(" ").trim().toLowerCase());
    const blank = saw.filter((x) => x.split(/\s+/).filter(Boolean).length < 3).length;
    if (blank) out.push(`clip ${c}: ${blank} rows in review/clip${c}.md don't say after the arrow what is seen or heard, and when`);
    const same = saw.length - new Set(saw.map((x) => x.replace(/[\d.,:-]+/g, ""))).size;
    if (!blank && same > saw.length / 4) out.push(`clip ${c}: ${same} rows say the same as another one; look at each shot and write what is there`);
    if (!rows.length && !open) out.push(`clip ${c}: review/clip${c}.md has no rows; write it again with plan.mjs review`);
    const faults = (text.split(/^## Faults/m)[1] ?? "").split("\n").slice(2).filter((l) => l.includes("|")).length;
    if (wrong && !faults) out.push(`clip ${c}: ${wrong} rows are wrong, but nothing stands under "Faults"`);
    const lines = plan.shots.filter((s) => (s.clip ?? 1) === c).flatMap((s) => s.lines ?? []).length;
    const heard = json(at("review", `clip${c}`, "speech.json"));
    if (lines && !heard?.length) out.push(`clip ${c}: speech_check.py didn't run (review/clip${c}/speech.json)`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const open = openReview(process.argv[2] ?? ".");
  console.log(open.length ? open.join("\n") : "review complete");
  process.exit(open.length ? 1 : 0);
}
