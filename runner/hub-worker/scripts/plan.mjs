#!/usr/bin/env node
// The shot plan of a remake (plan.json, see references/plan.md): checked before anything is paid for,
// turned into the prompt, and used as the checklist for the finished render.
//
//   node plan.mjs check plan.json [script.txt]              lists every gap; exit 1 while there is one
//   node plan.mjs prompt plan.json [script.txt] [--clip 1]  the prompt, only from a plan that passes the check
//   node plan.mjs review plan.json --out review [--clip 1]  review.md (one row per thing to see or hear) and lines.json for speech_check.py
//   node plan.mjs selftest
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const MAX_CLIP = 30, MIN_CLIP = 4; // seconds the model makes in one go
const FAST = 5.5; // words a second: more than this can't be spoken
const GAP = 0.05;
const MOVES = /\b(walk|run|step|enter|leave|exit|cross|climb|jump|crawl|drive|ride|fall|push|pull|carr(?:y|ie)|approach|back|stand|sit)(?:s|es|ing|ped|ting)?\b/i;
const WAYS = /\b(left|right|toward|towards|away|into|out of|up|down|behind|forward|backward|closer|through|past|off|onto|over)\b/i;
const VAGUE = /\b(maybe|perhaps|somehow|something|someone|somebody|etc|and so on|tbd|not visible|unclear)\b|\?\?|\.\.\.$/i;
const STYLE_BAN = /\b(cinematic|film grain|8k|4k|\d+mm lens|masterpiece|hyper-?realistic)\b/i;
const TEXT_BAN = /\b(subtitles?|captions?|watermarks?|logos?|on-screen text|text overlay|banner|signboard)\b/i;
const NOT_SHOWN = /^not (in the picture|there yet|there any ?more|in this shot)/i;

const words = (s) => String(s ?? "").toLowerCase().replace(/[’`]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
const has = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text ?? "");
const num = (v) => typeof v === "number" && Number.isFinite(v);
const t = (v) => String(+(+v).toFixed(2));
const said = (s) => (typeof s === "string" ? s.trim() : "");
const clipOf = (s) => s.clip ?? 1;

/** Everything the plan leaves open or contradicts. `errors` stop the job; `warnings` are for a second look. */
export function check(plan, script) {
  const errors = [], warnings = [];
  const E = (where, what) => errors.push(`${where}: ${what}`), W = (where, what) => warnings.push(`${where}: ${what}`);
  const cast = plan.cast ?? {}, props = plan.props ?? {}, shots = Array.isArray(plan.shots) ? plan.shots : [];
  for (const k of ["style", "place", "light", "music", "ending"]) if (!said(plan[k])) E("plan", `"${k}" is empty`);
  if (!["cartoon", "real"].includes(plan.look)) E("plan", '"look" is "cartoon" or "real"');
  if (plan.look === "real" && /\b(animated|3d|cartoon|illustrated|cgi)\b/i.test(plan.style ?? "")) E("plan", 'a "real" video never has animated, 3D, cartoon or illustrated in its style');
  if (STYLE_BAN.test(plan.style ?? "")) E("plan", `style: leave out "${plan.style.match(STYLE_BAN)[0]}", say what is seen`);
  if (!shots.length) E("plan", "no shots");

  const names = Object.keys(cast);
  for (const [n, c] of Object.entries(cast)) {
    if (n !== n.toUpperCase()) E(n, "write cast names in capitals");
    if (words(c.look).length < 6) E(n, "describe hair, build and clothes in one sentence (look)");
  }
  for (const [n, p] of Object.entries(props)) {
    if (!said(p.look)) E(`prop ${n}`, "say what it looks like (look)");
    if (!Number.isInteger(p.count) || p.count < 1) E(`prop ${n}`, "say how many there are in the whole video (count)");
  }

  // Time: the shots of each clip follow each other without a gap, from 0 to the clip's end.
  const clips = [...new Set(shots.map(clipOf))];
  for (const c of clips) {
    let at = 0;
    for (const s of shots.filter((x) => clipOf(x) === c)) {
      if (!num(s.start) || !num(s.end) || s.end <= s.start) { E(`shot ${s.n}`, "needs a start and a later end"); continue; }
      if (Math.abs(s.start - at) > GAP) E(`shot ${s.n}`, `starts at ${t(s.start)} but the shot before ends at ${t(at)}${clips.length > 1 ? ` (clip ${c}; every clip counts from 0)` : ""}`);
      at = s.end;
    }
    const want = Array.isArray(plan.seconds) ? plan.seconds[clips.indexOf(c)] : plan.seconds;
    if (!Number.isInteger(want) || want < MIN_CLIP || want > MAX_CLIP) E(`clip ${c}`, `"seconds" is a whole number from ${MIN_CLIP} to ${MAX_CLIP} per clip; longer: two clips, cut at a scene change`);
    else if (Math.abs(at - want) > 0.5) E(`clip ${c}`, `the shots end at ${t(at)}, the clip lasts ${want} s`);
    const count = shots.filter((x) => clipOf(x) === c).length;
    if (count > Math.max(6, want * 0.57)) W(`clip ${c}`, `${count} shots in ${want} s: the model drops some; two clips when a scene change allows it`);
  }

  // Each shot: who, where, what, props, speech, sound, and how it follows the one before.
  const all = []; // every line in order
  let prev = null;
  for (const s of shots) {
    const w = `shot ${s.n}`, who = s.who ?? {}, seen = Object.keys(who), actions = Array.isArray(s.action) ? s.action : [], lines = Array.isArray(s.lines) ? s.lines : [];
    if (!said(s.camera)) E(w, "no framing and camera position (camera)");
    if (!["start", "continues", "new place", "later"].includes(s.follows)) E(w, '"follows" is "start", "continues", "new place" or "later"');
    if (s.follows === "new place" && !said(s.place)) E(w, 'a new place needs its own "place"');
    if (!seen.length && !said(s.shows)) E(w, 'nobody in the picture: say what it shows ("shows")');
    for (const n of seen) {
      if (!cast[n]) E(w, `${n} is not in the cast`);
      if (words(who[n]).length < 3) E(w, `${n}: say where in the picture and which way they face`);
    }
    if (!actions.length) E(w, 'no action; a still moment is one too: "MAYA HOLDS the look, still"');
    let last = -1;
    for (const a of actions) {
      if (!num(a.at) || a.at < s.start - GAP || a.at > s.end) E(w, `action "${a.do}" needs a time (at) inside the shot`);
      if (num(a.at) && a.at < last) E(w, `action "${a.do}" is earlier than the one before it`);
      last = a.at;
      if (words(a.do).length < 2) E(w, "an action is empty");
      const subject = names.some((n) => has(a.do, n)) || Object.keys(props).some((p) => has(a.do, p)) || /\bcamera\b/i.test(a.do) || !seen.length;
      if (!subject) E(w, `action "${a.do}": name who or what does it`);
      if (MOVES.test(a.do) && !WAYS.test(a.do)) E(w, `action "${a.do}": give the movement a direction (toward the door, to frame left)`);
    }
    for (const n of names) if (!who[n] && actions.some((a) => new RegExp(`^${n}\\b`).test(a.do ?? ""))) E(w, `${n} acts but isn't in "who"`);

    // Props: every one of them has a place in every shot, and only an action moves it.
    for (const p of Object.keys(props)) {
      const now = said(s.props?.[p]);
      if (!now) { E(w, `prop ${p}: say where it is, or "not in the picture"`); continue; }
      const before = said(prev?.props?.[p]);
      const moved = before && !NOT_SHOWN.test(now) && !NOT_SHOWN.test(before) && now.toLowerCase() !== before.toLowerCase();
      if (moved && s.follows === "continues" && ![...actions, ...(prev.action ?? [])].some((a) => has(a.do, p))) E(w, `prop ${p} went from "${before}" to "${now}" without an action that moves it`);
    }
    for (const p of Object.keys(s.props ?? {})) if (!props[p]) E(w, `prop ${p} is not in the plan's props`);
    if (!Array.isArray(s.sound)) E(w, '"sound" is a list; [] when nothing is heard but the music');

    for (const l of lines) {
      const lw = `${w}, "${l.say}"`;
      if (!cast[l.who]) { E(lw, `the speaker ${l.who ?? "(none)"} is not in the cast`); continue; }
      if (!words(l.say).length) E(lw, "no words");
      if (!num(l.start) || !num(l.end) || l.end <= l.start) { E(lw, "needs a start and a later end"); continue; }
      if (l.start < s.start - GAP || l.end > s.end + GAP) E(lw, `${t(l.start)}-${t(l.end)} is outside the shot (${t(s.start)}-${t(s.end)}): split the line where the picture cuts`);
      if (words(l.say).length / (l.end - l.start) > FAST) E(lw, `${words(l.say).length} words in ${t(l.end - l.start)} s can't be spoken`);
      if (!said(l.how)) E(lw, 'no delivery (how): "quiet, surprised"');
      if (!["seen", "off screen"].includes(l.mouth)) E(lw, '"mouth" is "seen" (the speaker\'s face is in the picture) or "off screen"');
      if (l.mouth === "seen" && !who[l.who]) E(lw, `${l.who} speaks with a visible mouth but isn't in the picture`);
      const busy = actions.find((a) => !a.quiet && !new RegExp(`^${l.who}\\b`).test(a.do ?? "") && MOVES.test(a.do ?? "") && a.at > l.start - 0.3 && a.at < l.end);
      if (busy) E(lw, `"${busy.do}" happens at the same moment: the model then forgets the speaker. Give it its own moment; when the source really overlaps, "quiet": true on the action makes it the smaller thing`);
      const same = all.at(-1);
      if (same && clipOf(same.shot) === clipOf(s) && l.start < same.end - GAP && !l.together) E(lw, `starts before "${same.say}" ends; "together": true when the source really overlaps`);
      const twin = all.find((x) => words(x.say).join(" ") === words(l.say).join(" "));
      if (twin && !l.again) E(lw, `the same words as in shot ${twin.shot.n}. Said once in the source: take one out. Really said twice: "again": true`);
      all.push({ ...l, shot: s });
    }
    prev = s;
  }

  const speakers = [...new Set(all.map((l) => l.who))];
  for (const n of speakers) {
    if (words(cast[n].voice).length < 3) E(n, 'speaks, so needs a voice: "a man\'s voice, low and calm"');
    if (!["low", "high"].includes(cast[n].pitch)) E(n, '"pitch" is "low" (a man) or "high" (a woman or a child)');
    for (const m of speakers) if (n < m && words(cast[n].voice).join(" ") === words(cast[m].voice).join(" ")) E(n, `has the same voice as ${m}: make them clearly different`);
  }
  if (script != null) {
    const a = words(script), b = all.flatMap((l) => words(l.say));
    const i = a.findIndex((x, k) => x !== b[k]);
    if (a.length !== b.length || i >= 0) {
      const k = i >= 0 ? i : a.length;
      E("script", `the lines differ from script.txt at word ${k + 1}: script "${a.slice(k, k + 6).join(" ")}", plan "${b.slice(k, k + 6).join(" ")}"`);
    }
  } else if (all.length) E("script", "the plan has lines, so give script.txt too");

  const texts = [["style", plan.style], ["place", plan.place], ["light", plan.light], ["ending", plan.ending], ...names.map((n) => [n, cast[n].look]), ...Object.entries(props).map(([n, p]) => [`prop ${n}`, p.look]),
    ...shots.flatMap((s) => [s.camera, s.place, s.shows, ...Object.values(s.who ?? {}), ...Object.values(s.props ?? {}), ...(s.action ?? []).map((a) => a.do)].map((x) => [`shot ${s.n}`, x]))];
  for (const [w, x] of texts) {
    if (VAGUE.test(x ?? "")) E(w, `"${x}" leaves it open: look at the frames and say what is there`);
    if (TEXT_BAN.test(x ?? "")) E(w, `"${x}": text, logos and signs never go into the picture`);
  }
  return { errors, warnings };
}

const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const dot = (s) => (/[.!?]$/.test(said(s)) ? said(s) : `${said(s)}.`);

/** The prompt of one clip. Every fact of the plan once, each line inside the shot it is spoken in. */
export function prompt(plan, clip = 1) {
  const shots = plan.shots.filter((s) => clipOf(s) === clip), lines = shots.flatMap((s) => s.lines ?? []);
  const inClip = (n) => shots.some((s) => s.who?.[n] || (s.lines ?? []).some((l) => l.who === n) || (s.action ?? []).some((a) => has(a.do, n)));
  const cast = Object.entries(plan.cast ?? {}).filter(([n]) => inClip(n));
  const props = Object.entries(plan.props ?? {}).filter(([p]) => shots.some((s) => !NOT_SHOWN.test(s.props?.[p] ?? "")));
  const speaks = new Set(lines.map((l) => l.who));
  const out = [];
  out.push(`STYLE: ${dot(plan.style)} Vertical 9:16. Light: ${dot(plan.light)} Hard cuts only between shots, no fades, no fade to black. No on-screen text, subtitles, captions, logos, watermarks or brand names.`);
  out.push(`PLACE: ${dot(plan.place)}`);
  if (plan.references) out.push(`REFERENCES: ${dot(plan.references)}`);
  out.push(`CAST:\n${cast.map(([n, c]) => `${n}: ${dot(c.look)}${speaks.has(n) ? ` ${n}'s voice: ${dot(c.voice)}` : ""}`).join("\n")}`);
  if (props.length) out.push(`PROPS: ${props.map(([n, p]) => `${p.count === 1 ? "only ONE" : `exactly ${p.count}`} ${n} in the whole video (${said(p.look)})`).join("; ")}.`);
  const body = shots.map((s, i) => {
    const seen = Object.keys(s.who ?? {}), parts = [`Shot ${i + 1} (${t(s.start)}-${t(s.end)}s): ${dot(s.camera)}`];
    if (i && s.follows !== "continues") parts.push(s.follows === "later" ? "Later." : "A new place.");
    if (s.place) parts.push(dot(s.place));
    if (s.shows) parts.push(dot(s.shows));
    for (const n of seen) parts.push(dot(`${n} is ${said(s.who[n])}`));
    for (const [p] of props) if (!NOT_SHOWN.test(s.props[p])) parts.push(dot(`The ${p} is ${said(s.props[p])}`));
    // Actions and lines together, in the order they happen; at the same moment the speaker comes first.
    const events = [...(s.lines ?? []).map((l) => ({ at: l.start, k: 0, l })), ...s.action.map((a) => ({ at: a.at, k: 1, a }))].sort((x, y) => x.at - y.at || x.k - y.k);
    for (const { l, a } of events) {
      if (a) { parts.push(dot(`${t(a.at)}s: ${a.quiet ? "meanwhile, small and in the background, " : ""}${said(a.do)}`)); continue; }
      const others = seen.filter((n) => n !== l.who && !(s.lines ?? []).some((x) => x.together && x.who === n)), quiet = others.length ? ` ${list(others)} ${others.length > 1 ? "keep their mouths" : "keeps the mouth"} closed and ${others.length > 1 ? "listen" : "listens"}.` : "";
      parts.push(l.mouth === "seen"
        ? `${t(l.start)}-${t(l.end)}s: ${l.who} speaks, face visible, lips moving with every word, in ${l.who}'s own voice (${said(plan.cast[l.who].voice)}), ${said(l.how)}: "${said(l.say)}"${quiet}`
        : `${t(l.start)}-${t(l.end)}s: ${l.who} is heard from off screen, in ${l.who}'s own voice (${said(plan.cast[l.who].voice)}), ${said(l.how)}: "${said(l.say)}" Nobody in the picture moves their lips.`);
    }
    if ((s.lines ?? []).length) parts.push(`After ${s.lines.length > 1 ? "these lines" : "this line"} nobody speaks until the cut.`);
    if (lines.length && !(s.lines ?? []).length && seen.length) parts.push(`Nobody speaks in this shot; ${seen.length > 1 ? "all mouths stay" : `${seen[0]}'s mouth stays`} closed.`);
    if (s.sound.length) parts.push(`Sound: ${s.sound.join("; ")}.`);
    return parts.join(" ");
  });
  const more = plan.shots.some((s) => clipOf(s) > clip);
  out.push(`SHOTS:\n${body.join("\n")}\n${more ? "The clip ends inside its last shot, picture running, no fade." : `The video ends on: ${dot(plan.ending)} The picture holds to the last frame, no fade, no extra shot.`}`);
  const speech = lines.length ? `Exactly ${lines.length} spoken ${lines.length > 1 ? "lines, each" : "line,"} said once, only by the person named, only at its time${plan.language ? `, in ${plan.language}` : ""}. No other words, no echo, no repeated line, no narrator.` : "No spoken words, no voices.";
  out.push(`AUDIO: ${speech} Music: ${dot(plan.music)}${lines.length ? " Low under the voices." : ""}`);
  return out.join("\n\n") + "\n";
}

/** The same plan as a checklist for the finished clip. */
export function review(plan, clip = 1) {
  const shots = plan.shots.filter((s) => clipOf(s) === clip), rows = [], lines = [];
  for (const [i, s] of shots.entries()) {
    rows.push(`\n## Shot ${i + 1} (${t(s.start)}-${t(s.end)} s)`, `- [ ] picture: ${s.camera}${s.shows ? `; ${s.shows}` : ""}`);
    for (const [n, w] of Object.entries(s.who ?? {})) rows.push(`- [ ] ${n}: ${w}; same face, hair and clothes as in the other shots`);
    for (const a of s.action ?? []) rows.push(`- [ ] ${t(a.at)} s: ${a.do}`);
    for (const [p, w] of Object.entries(s.props ?? {})) rows.push(NOT_SHOWN.test(w) ? `- [ ] no ${p} in the picture` : `- [ ] ${p}: ${w}; ${plan.props[p].count} in all, not more`);
    for (const l of s.lines ?? []) {
      lines.push({ start: l.start, end: l.end, speaker: l.who, voice: plan.cast[l.who].pitch, text: l.say });
      rows.push(`- [ ] ${t(l.start)} s: "${l.say}" heard once, in ${l.who}'s voice, ${l.mouth === "seen" ? `${l.who}'s lips move, nobody else's` : "nobody's lips move"}`);
    }
    if (!(s.lines ?? []).length) rows.push("- [ ] no voice, no moving lips");
  }
  const md = `# Review of clip ${clip}\n\nGo through every row with the frames and the transcript. Tick what is right; write what is wrong after the row, with its time and how it was repaired.\n${rows.join("\n")}\n\n## The whole clip\n- [ ] ${lines.length ? `${lines.length} lines heard, none missing, none twice, no extra words` : "no spoken words at all"}\n- [ ] no letters, logos or signs anywhere, first and last second included\n- [ ] hard cuts as planned: no fades, no leftover flash of another shot, the last shot is the planned one\n- [ ] no extra limbs, no melted faces, nothing doubled\n\n## Faults\nOne line each, also when repaired: kind | time | what | repaired how, or "stays". Kinds: story, cast, props, place, direction, speech, sound, cuts, text.\n`;
  return { md, lines };
}

function selftest() {
  const plan = () => ({
    look: "cartoon", seconds: 6, style: "Soft 3D animated film look, natural motion", place: "A small restaurant at night", light: "warm lamp on the table", music: "soft piano", ending: "MAYA's face, still", language: "English",
    cast: { MAYA: { look: "a woman of 25 with a brown bob, green dress, slim", voice: "a woman's voice, light and clear", pitch: "high" }, ETHAN: { look: "a man of 28 with short black hair, white shirt, tall", voice: "a man's voice, low and calm", pitch: "low" } },
    props: { phone: { look: "a black phone", count: 1 } },
    shots: [
      { n: 1, start: 0, end: 3, follows: "start", camera: "Medium shot from the side, still", who: { MAYA: "at frame left, facing ETHAN", ETHAN: "at frame right, facing MAYA" }, props: { phone: "in MAYA's right hand" }, action: [{ at: 0, do: "MAYA lowers the phone onto the table" }], lines: [{ who: "MAYA", start: 0.5, end: 2, say: "That was my guy friend.", how: "casual", mouth: "seen" }], sound: ["the phone clicks on the wood"] },
      { n: 2, start: 3, end: 4.5, follows: "continues", camera: "Close-up of ETHAN, still", who: { ETHAN: "in the centre, facing the camera" }, props: { phone: "not in the picture" }, action: [{ at: 3, do: "ETHAN raises one eyebrow" }], lines: [{ who: "ETHAN", start: 3.3, end: 4.1, say: "Guy friend?", how: "quiet, surprised", mouth: "seen" }], sound: [] },
      { n: 3, start: 4.5, end: 6, follows: "continues", camera: "Close-up of MAYA, still", who: { MAYA: "in the centre, facing the camera" }, props: { phone: "not in the picture" }, action: [{ at: 4.5, do: "MAYA HOLDS his look, still" }], lines: [], sound: [] },
    ],
  });
  const script = "That was my guy friend. Guy friend?";
  assert.deepEqual(check(plan(), script), { errors: [], warnings: [] });
  const p = prompt(plan());
  for (const [re, n] of [[/"Guy friend\?"/g, 1], [/only ONE phone/g, 1], [/Nobody speaks in this shot; MAYA's mouth stays closed/g, 1], [/Exactly 2 spoken lines/g, 1], [/ETHAN keeps the mouth closed and listens/g, 1], [/The phone is/g, 1]]) assert.equal((p.match(re) ?? []).length, n, String(re));
  const bad = (change, re, sc = script) => { const x = plan(); change(x); const e = check(x, sc).errors; assert.ok(e.some((m) => re.test(m)), `${re} not in ${JSON.stringify(e)}`); };
  bad((x) => { x.shots[2].lines = [{ who: "MAYA", start: 4.6, end: 5.4, say: "Guy friend?", how: "surprised", mouth: "seen" }]; }, /same words as in shot 2/);
  bad((x) => { x.shots[1].start = 3.4; }, /starts at 3.4 but the shot before ends at 3/);
  bad((x) => { x.shots[1].lines[0].end = 5; }, /outside the shot/);
  bad((x) => { x.shots[0].lines[0].end = 0.7; }, /can't be spoken/);
  bad((x) => { x.shots[1].lines[0].who = "MAYA"; }, /isn't in the picture/);
  bad((x) => { x.shots[1].lines = []; }, /differ from script.txt at word 6/);
  bad((x) => { delete x.shots[1].props.phone; }, /say where it is/);
  bad((x) => { x.shots[1].props.phone = "in ETHAN's hand"; x.shots[0].action = [{ at: 0, do: "MAYA smiles warmly" }]; }, /without an action that moves it/);
  bad((x) => { x.shots[1].action = [{ at: 3, do: "ETHAN walks" }]; }, /direction/);
  bad((x) => { x.shots[1].action = [{ at: 3, do: "raises one eyebrow" }]; }, /name who/);
  bad((x) => { x.cast.ETHAN.voice = x.cast.MAYA.voice; }, /same voice/);
  bad((x) => { x.shots[0].action.push({ at: 1, do: "ETHAN stands up" }); }, /forgets the speaker/);
  { const x = plan(); x.shots[0].action.push({ at: 1, do: "ETHAN stands up", quiet: true }); assert.deepEqual(check(x, script).errors, []); assert.match(prompt(x), /meanwhile, small and in the background, ETHAN stands up/); }
  bad((x) => { x.look = "real"; }, /never has animated/);
  bad((x) => { x.shots[0].camera = "Medium shot, a banner behind them"; }, /never go into the picture/);
  bad((x) => { x.seconds = 40; }, /whole number from 4 to 30/);
  const r = review(plan());
  assert.equal(r.lines.length, 2); assert.equal(r.lines[1].voice, "low"); assert.match(r.md, /no phone in the picture/);
  const two = plan(); two.seconds = [4, 6]; two.shots = [{ ...two.shots[1], start: 0, end: 4, action: [{ at: 0, do: "ETHAN raises one eyebrow" }], follows: "start", lines: [] }, ...plan().shots.map((s) => ({ ...s, clip: 2 }))];
  assert.deepEqual(check(two, script).errors, []); assert.match(prompt(two, 2), /^SHOTS:\nShot 1 \(0-3s\)/m); assert.match(prompt(two, 1), /No spoken words/);
  console.log("ok");
}

function main([cmd, file, ...rest]) {
  if (cmd === "selftest") return selftest();
  const flag = (n) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
  if (!["check", "prompt", "review"].includes(cmd) || !file) { console.error("usage: plan.mjs check|prompt|review <plan.json> [script.txt] [--clip N] [--out dir]"); process.exit(2); }
  const plan = JSON.parse(fs.readFileSync(file, "utf8")), clip = Number(flag("clip") ?? 1);
  const txt = rest[0] && !rest[0].startsWith("--") ? rest[0] : [path.join(path.dirname(file), "script.txt")].find((f) => fs.existsSync(f));
  const { errors, warnings } = check(plan, txt ? fs.readFileSync(txt, "utf8") : null);
  for (const w of warnings) console.error(`look again: ${w}`);
  if (errors.length) { for (const e of errors) console.error(`FIX ${e}`); console.error(`${errors.length} to fix in the plan. Nothing is rendered before this passes.`); process.exit(1); }
  if (!plan.shots.some((s) => clipOf(s) === clip)) { console.error(`no clip ${clip} in the plan`); process.exit(2); }
  if (cmd === "check") return console.log(`plan ok: ${plan.shots.length} shots, ${plan.shots.flatMap((s) => s.lines ?? []).length} lines, ${Object.keys(plan.props ?? {}).length} props`);
  if (cmd === "prompt") return process.stdout.write(prompt(plan, clip));
  const out = flag("out") ?? "review", r = review(plan, clip);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "review.md"), r.md);
  fs.writeFileSync(path.join(out, "lines.json"), JSON.stringify(r.lines, null, 1));
  console.log(`${path.join(out, "review.md")}, ${path.join(out, "lines.json")} (${r.lines.length} lines, planned times)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
