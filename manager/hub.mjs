#!/usr/bin/env node
// The system manager's one tool: `hub see ...` looks, `hub do ...` changes. It talks to the panel's /api/manager with a key
// that opens nothing else; the panel holds the list of what is allowed (src/lib/managerRules.ts).
// Reads HUB_URL and MANAGER_TOKEN from the .env in the manager's folder. Setup: manager/README.md.
import fs from "node:fs";
import path from "node:path";

const HELP = `hub see today
hub see queue [profile]          hub see failed
hub see jobs                     hub see job <id>
hub see profile [name]           hub see characters <name>     (saves the images in work/characters/)
hub see reels [niche]            hub see planner
hub see carousels                hub see credits
hub see stats [profile]          hub see log
hub see folders [plan]           Drive folders that are booked, or one plan
hub see sounds "<profile>" [--search "song or artist"]      trending on Instagram now, or a search
hub see folder-plan "<profile>" <Drive folder link> --every 5h [--start "2026-12-24 18:00"] [--only instagram,tiktok] [--caption-file f]

hub do retry <post> <platform>
hub do pause <post>              hub do resume <post>
hub do move <post> "2026-12-24 17:30"
hub do edit <post> [--caption-file f] [--title "t"]
hub do sound <post> <sound-id> [--music 50] [--original 100]     mixes a sound into a waiting video, volumes in %
hub do sound <post> none
hub do cancel-job <id>           hub do retry-job <id>
hub do carousel <number> approve | remake "what to change" | reject ["why"]
hub do add-reel <link> "<niche>"
hub do add-accounts "<niche>" @one @two
hub do posts-per-week "<profile>" <number>
hub do videos on | off
hub do upload <file>             prints the file's id for schedule
hub do schedule "<profile>" <file-id>[,<file-id>] "2026-12-24 17:30" --caption-file f --title "t" [--only instagram,tiktok]
                [--sound <sound-id> --music 50 --original 100]
hub do book-folder <plan>        hub do stop-folder <plan>
hub do log-credits "<profile>" <credits> <model> --generation <Higgsfield id> [--kind image] [--seconds 15] [--what "clip 1"] [--url u]

Times are Italian time. Ids are the short ones that \`hub see\` prints.`;

const HOME = process.env.MANAGER_HOME || path.dirname(path.dirname(fs.realpathSync(process.argv[1])));
const env = {};
for (const line of fs.existsSync(path.join(HOME, ".env")) ? fs.readFileSync(path.join(HOME, ".env"), "utf8").split("\n") : []) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const HUB = (env.HUB_URL || "").replace(/\/$/, ""), KEY = env.MANAGER_TOKEN || "";

const TYPES = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
class Stop extends Error {}

async function call(method, route, opt = {}) {
  if (!HUB || !KEY) throw new Stop("The key is missing: this is for Mohitaksh");
  let res;
  try {
    res = await fetch(`${HUB}/api/manager/${route}`, { method, ...opt, headers: { Authorization: `Bearer ${KEY}`, ...opt.headers }, signal: AbortSignal.timeout(10 * 60_000) });
  } catch (e) {
    throw new Stop(`${method === "GET" ? "The panel doesn't answer" : "No answer from the panel. It may still have done it: look with `hub see` before trying again"} (${e.cause?.code || e.name})`);
  }
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  if (res.ok && json) return json;
  throw new Stop(res.status === 403 ? `Refused: ${json?.error}. Don't look for another way; pass it to Mohitaksh` : json?.error || `The panel answered ${res.status}`);
}
const change = (what, body) => call("POST", `do/${what}`, { headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** "--name value" pairs out, the rest in order. */
function split(args, allowed) {
  const rest = [], flags = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith("--")) { rest.push(args[i]); continue; }
    const k = args[i].slice(2);
    if (!allowed.includes(k)) throw new Stop(`Unknown option --${k}`);
    if (args[i + 1] === undefined) throw new Stop(`--${k} needs a value`);
    flags[k] = args[++i];
  }
  return { rest, flags };
}
const need = (rest, min, max) => { if (rest.length < min || rest.length > max) throw new Stop(`That command looks different:\n\n${HELP}`); };
const caption = (f) => (f["caption-file"] ? fs.readFileSync(f["caption-file"], "utf8") : undefined);

// The sounds seen so far with their links, which are too long to print. They work for about a day.
const SOUNDS = path.join(HOME, "work", ".sounds.json");
const savedSounds = () => { try { return JSON.parse(fs.readFileSync(SOUNDS, "utf8")); } catch { return {}; } };
const sound = (id) => { const s = savedSounds()[id]; if (!s) throw new Stop("Look with `hub see sounds` first and use an id from it"); return s; };

async function see([what, ...args]) {
  if (!what) throw new Stop(HELP);
  let q = { name: args.join(" ") };
  if (what === "folder-plan") {
    const { rest, flags: f } = split(args, ["every", "start", "only", "caption-file"]);
    need(rest, 2, 2);
    q = { name: rest[0], link: rest[1], every: f.every, start: f.start, only: f.only, caption: caption(f) };
  }
  if (what === "sounds") {
    const { rest, flags: f } = split(args, ["search"]);
    q = { name: rest.join(" "), search: f.search };
  }
  const query = new URLSearchParams(Object.entries(q).filter(([, v]) => v));
  const out = await call("GET", `see/${encodeURIComponent(what)}${query.size ? `?${query}` : ""}`);
  if (what === "sounds") {
    fs.writeFileSync(SOUNDS, JSON.stringify({ ...savedSounds(), ...Object.fromEntries(out.sounds.map((s) => [s.id, s])) }));
    return { ...out, sounds: out.sounds.map(({ id, title, artist }) => ({ id, title, artist })) };
  }
  if (what !== "characters") return out;
  const dir = path.join(HOME, "work", "characters", out.profile.replace(/[^\w.-]+/g, "-"));
  fs.mkdirSync(dir, { recursive: true });
  const saved = [];
  for (const [i, img] of out.images.entries()) {
    const res = await fetch(img.url);
    if (!res.ok) throw new Stop(`Couldn't load the image ${img.name}`);
    const file = path.join(dir, `${i + 1}${path.extname(new URL(img.url).pathname)}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    saved.push(file);
  }
  return { profile: out.profile, character: out.character, outfits: out.outfits, images: saved };
}

async function act([what, ...args]) {
  const { rest: a, flags: f } = split(args, { edit: ["caption-file", "title"], schedule: ["caption-file", "title", "only", "sound", "music", "original"], sound: ["music", "original"], "log-credits": ["generation", "kind", "seconds", "what", "url"] }[what] ?? []);
  switch (what) {
    case "retry": need(a, 2, 2); return change(what, { post: a[0], platform: a[1] });
    case "pause": case "resume": need(a, 1, 1); return change(what, { post: a[0] });
    case "move": need(a, 2, 3); return change(what, { post: a[0], time: a.slice(1).join(" ") });
    case "edit": need(a, 1, 1); return change(what, { post: a[0], caption: caption(f), title: f.title });
    case "cancel-job": case "retry-job": need(a, 1, 1); return change(what, { job: a[0] });
    case "carousel": need(a, 2, 99); return change(what, { number: Number(a[0]), action: a[1], note: a.slice(2).join(" ") });
    case "add-reel": need(a, 2, 9); return change(what, { link: a[0], niche: a.slice(1).join(" ") });
    case "add-accounts": need(a, 2, 99); return change(what, { niche: a[0], handles: a.slice(1).join(" ") });
    case "posts-per-week": need(a, 2, 2); return change(what, { profile: a[0], posts: Number(a[1]) });
    case "videos": need(a, 1, 1); if (!["on", "off"].includes(a[0])) throw new Stop("on or off?"); return change(what, { on: a[0] === "on" });
    case "upload": {
      need(a, 1, 1);
      const type = TYPES[path.extname(a[0]).toLowerCase()];
      if (!type) throw new Stop("Only JPG, PNG, WEBP, MP4, MOV, WEBM");
      const r = await call("PUT", `upload?${new URLSearchParams({ name: path.basename(a[0]), type })}`, { headers: { "content-type": type, "content-length": String(fs.statSync(a[0]).size) }, body: fs.createReadStream(a[0]), duplex: "half" });
      return { file: r.id, link: r.url, seconds: r.duration };
    }
    case "schedule": need(a, 3, 3); return change(what, { profile: a[0], media: a[1].split(","), time: a[2], caption: caption(f), title: f.title, platforms: f.only?.split(","), ...(f.sound ? { sound: sound(f.sound), music: f.music, original: f.original } : {}) });
    case "sound": need(a, 2, 2); return change(what, { post: a[0], ...(a[1] === "none" ? {} : { sound: sound(a[1]), music: f.music, original: f.original }) });
    case "book-folder": case "stop-folder": need(a, 1, 1); return change(what, { plan: Number(a[0]) });
    case "log-credits": need(a, 3, 3); return change(what, { profile: a[0], credits: Number(a[1]), model: a[2], ...f });
    default: throw new Stop(`Not on the manager's list. Don't look for another way; pass it to Mohitaksh.\n\n${HELP}`);
  }
}

/** An open chat read CLAUDE.md when it began. This is how it hears of a change without a restart. */
function manualNews() {
  const file = path.join(HOME, "CLAUDE.md"), at = fs.existsSync(file) ? fs.statSync(file).mtime : null;
  if (at && Date.now() - at.getTime() < 86400_000) console.log(`(${file} changed at ${at.toLocaleString("en-GB", { timeZone: "Europe/Rome" })} Italian time. If you last read it before that, read it again now, before you answer.)`);
}

const [verb, ...args] = process.argv.slice(2);
try {
  if (verb !== "see" && verb !== "do") throw new Stop(HELP);
  console.log(JSON.stringify(await (verb === "see" ? see(args) : act(args)), null, 1));
  manualNews();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
