#!/usr/bin/env node
// The shot plan of a remake (plan.json, see references/plan.md): checked before anything is paid for,
// turned into the prompt, and used as the checklist for the finished render.
//
//   node plan.mjs check plan.json [script.txt]              lists every gap; exit 1 while there is one
//   node plan.mjs prompt plan.json [script.txt] [--clip 1]  the prompt, only from a plan that passes the check
//   node plan.mjs review plan.json [--clip 1]  review/clip1.md (one row per thing to see or hear) and review/clip1/lines.json for speech_check.py
//   node plan.mjs selftest
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const MAX_CLIP = 30, MIN_CLIP = 4; // seconds the model makes in one go
const FAST = 5.5; // words a second: faster lines are the ones the model drops
const MANY_LINES = 12; // spoken lines in one clip
const GAP = 0.05;
const TAIL = 0.8; // seconds of picture after the last spoken line, or the model leaves the line out
const SLOW = 0.5; // fewer than this: the times aren't when the words are heard
const AROUND = 0.7; // seconds before a line in which someone else's action is still going on
const MOVES = /\b(walk|run|step|enter|leave|exit|cross|climb|crawl|drive|ride|approach|carr(?:y|ie))(?:s|es|ing|ped)?\b/i;
const STILL = /^(still|holds?|holding|listens?|looks?|looking|watches|watching|stares?|staring|waits?|keeps?|stays?|remains?|sits?|stands?|freezes?)$/;
const NOT_VERBS = new Set(["his", "eyes", "hands", "arms", "lips", "shoulders", "eyebrows", "always", "this", "as"]);
const HANDS_OFF = /\b(looks?|stares?|glances?|points?|nods?) (at|to|toward)\b|\b(sees|watches|notices)\b/i;
const MOUTH_BUSY = /\b(drinks?|sips?|eats?|chews?|bites?|kiss(?:es)?|covers?|covering|turns? (?:away|her back|his back|their back))\b/i;
const UP_DOWN = /\b(stand(?!ing)|stood|gets? (?:up|off|to (?:her|his|their) feet)|rises?|sits?\b|sat\b|jumps? up|kneels?|lies?\b)/i;
const SPEAKS = /\b(says?|saying|argues?|arguing|chats?|chatting|replies|reply|explains?|explaining|begs?|begging|speaks?|speaking|talks?|talking|whispers?|whispering|shouts?|shouting|asks?|answers?|repeats?|mutters?|yells?|tells?|sings?|singing|voices?|vocals?|lyrics|narrat\w+)\b|["“”]/i;
const YOUNG = /\b(girl|boy|teen\w*|child\w*|kid|petite|tiny|doll\w*|(?:big|large|huge|oversized)(?: \w+)? eyes)\b/i;
const NO_FACE = /\b(back of|only (?:her|his|their)|(?:her|his|their) back|from behind|hands? (?:only|in the)|facing away|face (?:hidden|turned away))\b/i; // in the picture, but no mouth to keep closed
const HIDDEN_FACE = /\b(her|his|their|its) back to (the )?camera|from behind|face (hidden|turned away|not visible)|facing away\b/i;
const WAYS = /\b(left|right|toward|towards|away|into|out of|up|down|behind|forward|backward|closer|through|past|off|onto|over)\b/i;
const VAGUE = /\b(maybe|perhaps|somehow|something|someone|somebody|etc|and so on|tbd|not visible|unclear)\b|\?\?|\.\.\.$/i;
const STYLE_BAN = /\b(cinematic|film grain|8k|4k|\d+mm lens|masterpiece|hyper-?realistic)\b/i;
const TEXT_BAN = /\b(subtitles?|captions?|watermarks?|logos?|on-screen text|text overlay|banner|signage|sign|lettering|letters|messages?|headline|poster|labels?)\b/i;
const NOT_SHOWN = /^(not (in the picture|there yet|there any ?more|in this shot)|out of (frame|the picture))/i;

const words = (s) => String(s ?? "").toLowerCase().replace(/[’`]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
const has = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text ?? "");
const num = (v) => typeof v === "number" && Number.isFinite(v);
const t = (v) => String(+(+v).toFixed(2));
const said = (s) => (typeof s === "string" ? s.trim() : "");
const clipOf = (s) => s.clip ?? 1;
const bare = (x) => words(x).filter((w) => !["a", "an", "the", "and", "so", "oh", "but", "well"].includes(w)).join(" ");
const place = (x) => words(x).join(" ");
const samePlace = (a, b) => `${place(a)} `.startsWith(`${place(b)} `) || `${place(b)} `.startsWith(`${place(a)} `);
/** Who does it: the first cast member an action names. */
const actor = (names, doing) => names.map((n) => [n, String(doing ?? "").search(new RegExp(`(^|[^\\p{L}])${n}(?![\\p{L}])`, "u"))]).filter((x) => x[1] >= 0).sort((a, b) => a[1] - b[1])[0]?.[0];
/** Their own posture, not that of "the seated ETHAN" beside them. */
const posture = (x) => { const m = said(x).replace(/\b(the|a) (seated|sitting|standing) /gi, "$1 ").match(/\b(seated|sits|sitting)\b|\b(standing|stands)\b/i); return m ? (m[1] ? "seated" : "standing") : null; };
/** The action without phrases whose verb means something else here. */
const plain = (x) => said(x).replace(/\bcross(?:es|ing)? (?:her|his|their) (?:arms|legs|fingers)\b/gi, "folds").replace(/\bruns? (?:a|her|his|their) (?:hand|finger)s?\b/gi, "moves a hand").replace(/\banswers? (?:the|her|his|their) (?:\w+ )?(?:phone|call|door)\b/gi, "opens it");
const clauses = (x) => said(x).split(/,|;|\band\b|\bthen\b|\bwhile\b/i);
/** Nothing in it moves: every verb is a hold, a look or a wait. */
const isStill = (x, names) => {
  const firsts = clauses(x).map((c) => words(c).filter((w) => !names.some((n) => words(n).includes(w)) && !/ly$|^(she|he|they|it)$/.test(w))[0]).filter(Boolean);
  return firsts.some((w) => STILL.test(w)) && !risesOrSits(x) && !/\bkeeps? \w+ing\b/i.test(x) && !firsts.some((w) => /[^s']s$/.test(w) && !NOT_VERBS.has(w) && !STILL.test(w));
};
const risesOrSits = (x) => UP_DOWN.test(said(x).replace(/\b(sits?|stands?|lies?) (still|there|quietly|calmly|silently|motionless|at|beside|next to|facing)\b/gi, "stays"));
/** "A waiter drops a tray", "The phone slides off": not done by someone from the cast. */
const byOther = (x) => /^(an?|another|two|three|some|the)\b/i.test(said(x)) && !/^the camera\b/i.test(said(x));

/** Everything the plan leaves open or contradicts. `errors` stop the job; `warnings` are for a second look. */
export function check(plan, script) {
  const errors = [], warnings = [];
  const E = (where, what) => errors.push(`${where}: ${what}`), W = (where, what) => warnings.push(`${where}: ${what}`);
  const cast = plan.cast ?? {}, props = plan.props ?? {}, shots = Array.isArray(plan.shots) ? plan.shots : [];
  for (const k of ["style", "place", "light", "music", "ending"]) if (!said(plan[k])) E("plan", `"${k}" is empty`);
  if (!["cartoon", "real"].includes(plan.look)) E("plan", '"look" is "cartoon" or "real"');
  if (plan.look === "real" && /\b(animated|3d|cartoon|illustrated|cgi)\b/i.test(plan.style ?? "")) E("plan", 'a "real" video never has animated, 3D, cartoon or illustrated in its style');
  if (YOUNG.test(plan.style ?? "") && Object.values(cast).some((c) => c.age >= 18)) E("plan", `style: "${plan.style.match(YOUNG)[0]}" draws the adults as children; leave it out`);
  if (STYLE_BAN.test(plan.style ?? "")) E("plan", `style: leave out "${plan.style.match(STYLE_BAN)[0]}", say what is seen`);
  if (!shots.length) E("plan", "no shots");
  if (typeof plan.speech !== "boolean") E("plan", '"speech" is true when anyone speaks in the source, false when nobody does');
  if (/\b(fades?|fading|dissolves?|black screen|to black)\b/i.test(plan.ending ?? "")) E("plan", "ending: name the last picture; a fade or an end card is added with ffmpeg afterwards");
  if (SPEAKS.test(plan.music ?? "")) E("plan", "music: no voices or vocals, the model turns them into speech");
  const lastWho = Object.keys(shots.at(-1)?.who ?? {});
  for (const n of Object.keys(cast)) if (has(plan.ending, n) && !lastWho.includes(n)) E("plan", `ending names ${n}, who isn't in the last shot`);

  const names = Object.keys(cast);
  for (const [n, c] of Object.entries(cast)) {
    if (n !== n.toUpperCase()) E(n, "write cast names in capitals");
    if (!c.unseen && words(c.look).length < 6) E(n, "describe hair, build and clothes in one sentence (look)");
    if (!c.unseen && !(num(c.age) && c.age > 0) && c.age !== "not a person") E(n, 'give the age in years: "age": 28 ("not a person" for an animal or a thing)');
    if (!c.unseen && c.age >= 18 && YOUNG.test(c.look ?? "")) E(n, `"${c.look.match(YOUNG)[0]}" makes the model draw a child; describe a grown person of ${c.age}`);
    if (!c.unseen && num(c.age) && !said(c.height) && names.filter((m) => num(cast[m].age) && !cast[m].unseen).length > 1) E(n, 'give the height next to the others: "height": "half a head shorter than ETHAN"');
  }
  for (const n of names) if (cast[n].unseen && shots.some((s) => s.who?.[n])) E(n, "is marked unseen but stands in a shot");
  for (const [n, p] of Object.entries(props)) {
    if (!said(p.look)) E(`prop ${n}`, "say what it looks like (look)");
    if (p.count !== "many" && !(Number.isInteger(p.count) && p.count > 0)) E(`prop ${n}`, 'say how many there are in the whole video (count): a number, or "many"');
  }

  // Time: the shots of each clip follow each other without a gap, from 0 to the clip's end.
  const clips = [...new Set(shots.map(clipOf))];
  const lengths = Array.isArray(plan.seconds) ? plan.seconds : [plan.seconds];
  if (lengths.length !== clips.length) E("plan", `"seconds" gives ${lengths.length} clip(s), the shots have ${clips.length}`);
  for (const c of clips) {
    let at = 0;
    for (const s of shots.filter((x) => clipOf(x) === c)) {
      if (!num(s.start) || !num(s.end) || s.end <= s.start) { E(`shot ${s.n}`, "needs a start and a later end"); continue; }
      if (Math.abs(s.start - at) > GAP) E(`shot ${s.n}`, `starts at ${t(s.start)} but the shot before ends at ${t(at)}${clips.length > 1 ? ` (clip ${c}; every clip counts from 0)` : ""}`);
      at = s.end;
    }
    const want = lengths[clips.indexOf(c)];
    for (const s of shots.filter((x) => clipOf(x) === c)) for (const l of s.lines ?? []) if (l.end > want) E(`shot ${s.n}, "${l.say}"`, `ends at ${t(l.end)}, after the clip's ${want} s`);
    if (!Number.isInteger(want) || want < MIN_CLIP || want > MAX_CLIP) E(`clip ${c}`, `"seconds" is a whole number from ${MIN_CLIP} to ${MAX_CLIP} per clip; longer: two clips, cut at a scene change`);
    else if (Math.abs(at - want) > 0.5) E(`clip ${c}`, `the shots end at ${t(at)}, the clip lasts ${want} s`);
    const count = shots.filter((x) => clipOf(x) === c).length;
    if (count > Math.max(6, want * 0.57)) W(`clip ${c}`, `${count} shots in ${want} s: the model drops some; two clips when a scene change allows it`);
    const talk = shots.filter((x) => clipOf(x) === c).flatMap((x) => (x.lines ?? []).filter((l) => !l.runs_on)).length;
    const end = Math.max(0, ...shots.filter((x) => clipOf(x) === c).flatMap((x) => (x.lines ?? []).map((l) => l.end)).filter(num));
    if (end && want - end < TAIL - GAP) (want < MAX_CLIP ? E : W)(`clip ${c}`, `the last line ends ${t(want - end)} s before the clip does: the model leaves it out. Make the last shot and the clip a second longer and cut the extra picture off afterwards`);
    if (talk > MANY_LINES) W(`clip ${c}`, `${talk} spoken lines in one clip: lines go missing or are echoed. Two clips, divided at a cut where nobody is speaking, cost the same`);
  }

  // Each shot: who, where, what, props, speech, sound, and how it follows the one before.
  const all = []; // every line in order
  let prev = null;
  const since = {}; // per prop and person: the actions since they were last placed, that shot's own included
  const where = {}, stands = {}; // the last known place of each prop and posture of each person
  for (const s of shots) {
    const w = `shot ${s.n}`, who = s.who ?? {}, seen = Object.keys(who), actions = Array.isArray(s.action) ? s.action : [], lines = Array.isArray(s.lines) ? s.lines : [];
    if (!said(s.camera)) E(w, "no framing and camera position (camera)");
    if (!["start", "continues", "new place", "later"].includes(s.follows)) E(w, '"follows" is "start", "continues", "new place" or "later"');
    if ((s.follows === "start") !== (s === shots[0])) E(w, '"start" is for the first shot of the video, and only for it');
    if (s.follows !== "continues") { for (const k of Object.keys(where)) delete where[k]; for (const k of Object.keys(stands)) delete stands[k]; for (const k of Object.keys(since)) delete since[k]; }
    for (const k of [...names, ...Object.keys(props)]) since[k] = [...(since[k] ?? []), ...actions];
    if (actions.length > Math.max(2, (s.end - s.start) * 1.5 + 1)) E(w, `${actions.length} actions in ${t(s.end - s.start)} s: keep the ones that matter`);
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
      if (SPEAKS.test(plain(a.do)) && !/\bwordless/i.test(a.do)) E(w, `action "${a.do}": speech only goes into "lines", with words, speaker and voice`);
      if (MOVES.test(plain(a.do)) && !WAYS.test(a.do)) E(w, `action "${a.do}": give the movement a direction (toward the door, to frame left)`);
      if (/\b(picks? up|grabs?|takes? out|pulls? out|puts? down|throws?|drops?) (an?|the|her|his|their) (?!(hand|arm|head|shoulder|gaze|eye|chair|seat)s?\b)/i.test(a.do) && !Object.keys(props).some((p) => has(a.do, p))) W(w, `action "${a.do}": what is handled there isn't in "props"`);
    }
    for (const a of actions) { const n = actor(names, a.do); if (n && !who[n]) E(w, `action "${a.do}": ${n} isn't in "who"`); }
    for (const n of seen) {
      const now = posture(who[n]);
      if (now && stands[n] && now !== stands[n] && !since[n]?.some((a) => actor(names, a.do) === n && UP_DOWN.test(a.do))) E(w, `${n} was ${stands[n]} and is now ${now}, without an action that does it`);
      if (now) { stands[n] = now; since[n] = [...actions]; }
    }

    // Props: every one of them has a place in every shot, and only an action moves it.
    for (const p of Object.keys(props)) {
      const now = said(s.props?.[p]);
      if (!now) { E(w, `prop ${p}: say where it is, or "not in the picture"`); continue; }
      if (NOT_SHOWN.test(now)) continue;
      if (props[p].count === 1 && /\b(one|another)\b.*\b(one|another)\b/i.test(now)) E(w, `prop ${p}: there is one, so it can't be in two places ("${now}")`);
      if (where[p] && !samePlace(where[p], now) && !since[p].some((a) => clauses(a.do).some((c) => has(c, p) && !HANDS_OFF.test(c)))) E(w, `prop ${p} went from "${where[p]}" to "${now}" without an action that moves it`);
      where[p] = now;
      since[p] = [...actions];
    }
    for (const p of Object.keys(s.props ?? {})) if (!props[p]) E(w, `prop ${p} is not in the plan's props`);
    if (!Array.isArray(s.sound)) E(w, '"sound" is a list; [] when nothing is heard but the music');
    else for (const x of s.sound) if (SPEAKS.test(x) && !/\bwordless/i.test(x)) E(w, `sound "${x}": voices only go into "lines"; a yell, laugh or sob without words is "wordless"`);

    for (const l of lines) {
      const lw = `${w}, "${l.say}"`;
      if (!cast[l.who]) { E(lw, `the speaker ${l.who ?? "(none)"} is not in the cast`); continue; }
      if (!words(l.say).length) E(lw, "no words");
      if (!num(l.start) || !num(l.end) || l.end <= l.start) { E(lw, "needs a start and a later end"); continue; }
      if (l.start < s.start - GAP || l.end > s.end + GAP) E(lw, `${t(l.start)}-${t(l.end)} is outside the shot (${t(s.start)}-${t(s.end)}): split the line where the picture cuts`);
      if (!l.fast && words(l.say).length / (l.end - l.start) > FAST) E(lw, `${words(l.say).length} words in ${t(l.end - l.start)} s: the model drops lines this fast. Start it earlier or let it run into the pause around it; no pause to use: "fast": true`);
      if (l.end - l.start > 1.5 && words(l.say).length / (l.end - l.start) < SLOW) E(lw, `${words(l.say).length} word(s) in ${t(l.end - l.start)} s: give the time the words are really heard`);
      if (words(l.proof).length < 3) E(lw, 'say what in the source shows who speaks (proof): "her lips move at 13.1 s", "his voice, he is off screen"');
      if (!said(l.how)) E(lw, 'no delivery (how): "quiet, surprised"');
      if (!["seen", "turned away", "off screen"].includes(l.mouth)) E(lw, '"mouth" is "seen" (their lips are in the picture), "turned away" (in the picture, lips not visible) or "off screen"');
      if (l.mouth !== "off screen" && !who[l.who]) E(lw, `${l.who} speaks in the picture but isn't in "who"`);
      if (l.mouth === "off screen" && who[l.who]) E(lw, `${l.who} is in the picture, so "seen" or "turned away"`);
      if (l.mouth === "seen" && (HIDDEN_FACE.test(who[l.who] ?? "") || (seen.length === 1 && HIDDEN_FACE.test(s.camera ?? "")))) E(lw, `${l.who}'s face can't be seen in this shot`);
      for (const a of actions.filter((x) => x.at < l.end)) {
        const n = byOther(a.do) ? "someone else" : actor(names, a.do), during = a.at > l.start - AROUND;
        if (n && n !== l.who && during && !a.quiet && !isStill(a.do, names) && !lines.some((x) => x.who === n && (x.together || l.together) && x.start < l.end && x.end > l.start)) E(lw, `"${a.do}" happens at the same moment: the model then forgets the speaker. Give it its own moment; when the source really overlaps, "quiet": true on the action makes it the smaller thing`);
        if (n === l.who && during && !a.while_speaking && (MOVES.test(plain(a.do)) || risesOrSits(a.do))) E(lw, `${n} says this during "${a.do}": the model drops the line. Finish the line first; when the source really shows both at once, "while_speaking": true on the action`);
        if (n === l.who && a.at >= l.start && l.mouth === "seen" && MOUTH_BUSY.test(a.do)) E(lw, `"${a.do}" hides or stops the speaker's mouth during the line`);
      }
      if (l.runs_on) {
        const from = all.at(-1);
        if (!from || from.who !== l.who || from.shot !== prev || Math.abs(from.end - prev.end) > 0.15 || Math.abs(l.start - s.start) > 0.15 || s.follows !== "continues") E(lw, '"runs_on" is for the second half of a line that the cut divides: same speaker, up to the cut and on from it');
      }
      const same = all.at(-1);
      if (same && clipOf(same.shot) === clipOf(s) && l.start < same.end - GAP && !l.together) E(lw, `starts before "${same.say}" ends; "together": true when the source really overlaps`);
      if (alike(same, l)) W(lw, `follows "${same.say}" with the same first word: the model runs the two into one sentence. Keep the source's whole pause between them, or give it 0.2 s more`);
      const twin = all.find((x) => bare(x.say) === bare(l.say));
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
  if (plan.speech === true && !all.length) E("plan", "the source has speech but the plan has no lines");
  if (plan.speech === false && (all.length || words(script).length)) E("plan", '"speech" is false but there are lines or a script.txt');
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

/** Two sentences of one speaker in a row that open with the same word: "You're not the title. You're the man." */
const alike = (a, b) => Boolean(a && a.who === b.who && !b.runs_on && words(a.say)[0] === words(b.say)[0] && b.start - a.end < 1);
const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const dot = (s) => (/[.!?]$/.test(said(s)) ? said(s) : `${said(s)}.`);

/** The prompt of one clip. Every fact of the plan once, each line inside the shot it is spoken in. */
export function prompt(plan, clip = 1) {
  const shots = plan.shots.filter((s) => clipOf(s) === clip), lines = shots.flatMap((s) => s.lines ?? []);
  const spoken = lines.filter((l) => !l.runs_on);
  const at = plan.shots.indexOf(shots[0]), home = plan.shots.slice(0, at + 1).findLast((s) => s.place)?.place ?? plan.place;
  const inClip = (n) => shots.some((s) => s.who?.[n] || (s.lines ?? []).some((l) => l.who === n) || (s.action ?? []).some((a) => has(a.do, n)));
  const cast = Object.entries(plan.cast ?? {}).filter(([n]) => inClip(n));
  const props = Object.entries(plan.props ?? {}).filter(([p]) => shots.some((s) => !NOT_SHOWN.test(s.props?.[p] ?? "")));
  const speaks = new Set(lines.map((l) => l.who));
  const out = [];
  out.push(`STYLE: ${dot(plan.style)} Vertical 9:16. Light: ${dot(plan.light)} Hard cuts only between shots, no fades, no fade to black. No on-screen text, subtitles, captions, logos, watermarks or brand names.`);
  out.push(`PLACE: ${dot(home)}`);
  if (plan.references) out.push(`REFERENCES: ${dot(plan.references)}`);
  out.push(`CAST:\n${cast.map(([n, c]) => `${n}: ${c.unseen ? "never seen, only heard." : `${dot(c.look)}${num(c.age) ? ` ${c.age} years old${c.age >= 18 ? ", a grown adult with an adult's face, height and body in every shot" : ""}${said(c.height) ? `, ${said(c.height)}` : ""}.` : ""}`}${speaks.has(n) ? ` ${n}'s voice: ${dot(c.voice)}` : ""}`).join("\n")}`);
  if (props.length) out.push(`PROPS: ${props.map(([n, p]) => `${p.count === "many" ? "many" : p.count === 1 ? "only ONE" : `exactly ${p.count}`} ${n} in the whole video (${said(p.look)})`).join("; ")}.`);
  let here = home;
  const body = shots.map((s, i) => {
    const seen = Object.keys(s.who ?? {}), parts = [`Shot ${i + 1} (${t(s.start)}-${t(s.end)}s): ${dot(s.camera)}`];
    if (i && s.follows !== "continues") parts.push(s.follows === "later" ? "Later." : "A new place.");
    if (s.place && (i || s.place !== home)) parts.push(dot(s.place));
    else if (i && here !== home) parts.push(`Same place as the shot before: ${dot(here)}`);
    if (s.place) here = s.place;
    if (s.shows) parts.push(dot(s.shows));
    for (const n of seen) parts.push(dot(`${n} is ${said(s.who[n])}`));
    for (const [p] of props) if (!NOT_SHOWN.test(s.props[p])) parts.push(dot(`${/'s /.test(p) ? "" : "The "}${p} ${plan.props[p]?.count !== 1 ? "are" : "is"} ${said(s.props[p])}`));
    // Actions and lines together, in the order they happen; at the same moment the speaker comes first.
    const events = [...(s.lines ?? []).map((l) => ({ at: l.start, k: 0, l })), ...s.action.map((a) => ({ at: a.at, k: 1, a }))].sort((x, y) => x.at - y.at || x.k - y.k);
    const last = events.filter((e) => e.l).at(-1)?.l, next = shots[i + 1]?.lines?.[0]?.runs_on;
    for (const { l, a } of events) {
      if (a) { parts.push(dot(`${t(a.at)}s: ${a.quiet ? "meanwhile, calmly, " : a.while_speaking && (s.lines ?? []).some((l) => l.start <= a.at && a.at < l.end && actor(Object.keys(plan.cast), a.do) === l.who) ? "while still speaking, " : ""}${said(a.do)}`)); continue; }
      const others = seen.filter((n) => n !== l.who && !NO_FACE.test(s.who[n]) && !(s.lines ?? []).some((x) => x.together && x.who === n));
      const quiet = others.length ? ` ${list(others)} ${others.length > 1 ? "listen, mouths" : "listens, mouth"} closed.` : "";
      const how = `${l.who}'s own voice (${said(plan.cast[l.who].voice).split(",")[0].trim()}), ${said(l.how)}${alike(lines[lines.indexOf(l) - 1], l) ? ", a new sentence after a clear pause" : ""}`, does = l.runs_on ? "goes on with the same sentence" : "speaks";
      parts.push(`${t(l.start)}-${t(l.end)}s: ${l.who} ${l.mouth === "seen" ? `${does} on camera, lips moving, ${how}` : l.mouth === "turned away" ? `${does}, face turned away, ${how}` : `${does} from off screen, ${how}`}: "${said(l.say)}"${quiet}`);
      if (l === last) parts.push(next ? "The sentence runs on over the cut." : "Then nobody speaks until the cut.");
    }
    const mouths = seen.filter((n) => !NO_FACE.test(s.who[n]));
    if (lines.length && !(s.lines ?? []).length && seen.length) parts.push(`Nobody speaks in this shot${!mouths.length ? "" : mouths.length > 1 ? "; all mouths stay closed" : `; ${mouths[0]}'s mouth stays closed`}.`);
    if (s.sound.length) parts.push(`Sound: ${s.sound.join("; ")}.`);
    return parts.join(" ");
  });
  const more = plan.shots.some((s) => clipOf(s) > clip);
  out.push(`SHOTS:\n${body.join("\n")}\n${more ? "The clip ends inside its last shot, picture running, no fade." : `The video ends on: ${dot(plan.ending)} The picture holds to the last frame, no fade, no extra shot.`}`);
  const speech = lines.length ? `Exactly ${spoken.length} spoken ${spoken.length > 1 ? "lines, each" : "line,"} said once, only by the person named, only at its time${plan.language ? `, in ${plan.language}` : ""}. No other words, no echo, no repeated line, no narrator.` : "No spoken words, no narrator.";
  out.push(`AUDIO: ${speech} Music: ${dot(plan.music)}${lines.length ? " Low under the voices." : ""}`);
  return out.join("\n\n") + "\n";
}

/** The same plan as a checklist for the finished clip. */
export function review(plan, clip = 1) {
  const shots = plan.shots.filter((s) => clipOf(s) === clip), rows = [], lines = [];
  const row = (x) => rows.push(`- [ ] ${x} -> `);
  for (const [i, s] of shots.entries()) {
    rows.push(`\n## Shot ${i + 1} (${t(s.start)}-${t(s.end)} s)`);
    const shown = Object.entries(s.props ?? {}).filter(([, w]) => !NOT_SHOWN.test(w));
    row(`picture: ${s.camera}${s.shows ? `; ${s.shows}` : ""}${shown.length ? `. Props: ${shown.map(([p, w]) => `${p} ${w}`).join("; ")}; no others` : ""}`);
    for (const [n, w] of Object.entries(s.who ?? {})) row(`${n}: ${w}; same face, hair and clothes as before; looks ${num(plan.cast[n].age) ? `${plan.cast[n].age} years old` : "as described"}${plan.cast[n].height ? `, ${plan.cast[n].height}` : ""}; the face fits what happens at every moment`);
    if (s.action?.length) row(`action: ${s.action.map((a) => `${t(a.at)} s ${a.do}`).join("; ")}`);
    for (const l of s.lines ?? []) {
      lines.push({ start: l.start, end: l.end, speaker: l.who, voice: plan.cast[l.who].pitch, text: l.say });
      row(`${t(l.start)} s: "${l.say}" heard once, in ${l.who}'s voice, ${l.mouth === "seen" ? `${l.who}'s lips move, nobody else's` : "nobody else's lips move"}`);
    }
    if (!(s.lines ?? []).length) row("no voice, no moving lips");
  }
  const md = `# Review of clip ${clip}\n\nGo through every row with the frames and the transcript. Shot by shot: open that shot's frames, then fill in its rows. [x] is right, [!] is wrong. After the arrow, what you SEE or hear and at which second ("1.4 s: she still smiles while he shouts"). The video can't be posted while a row has no mark or nothing after its arrow, and filling them all in at once with a script isn't a review.\n${rows.join("\n")}\n\n## The whole clip\n- [ ] ${lines.length ? `all ${lines.length} lines heard, none missing, none twice, no extra words` : "no spoken words at all"} -> \n- [ ] no letters, logos or signs anywhere, first and last second included -> \n- [ ] hard cuts as planned: no fades, no leftover flash of another shot, the last shot is the planned one -> \n- [ ] no extra limbs, no melted faces, nothing doubled -> \n\n## Faults\nOne line each, also when repaired: kind | time | what | repaired how, or "stays". Kinds: story, cast, props, place, direction, speech, sound, cuts, text.\n`;
  return { md, lines };
}

function selftest() {
  const plan = () => ({
    look: "cartoon", speech: true, seconds: 6, style: "Soft 3D animated film look, natural motion", place: "A small restaurant at night", light: "warm lamp on the table", music: "soft piano", ending: "MAYA's face, still", language: "English",
    cast: { MAYA: { age: 25, height: "half a head shorter than ETHAN", look: "a woman of 25 with a brown bob, green dress, slim", voice: "a woman's voice, light and clear", pitch: "high" }, ETHAN: { age: 28, height: "half a head taller than MAYA", look: "a man of 28 with short black hair, white shirt, tall", voice: "a man's voice, low and calm", pitch: "low" } },
    props: { phone: { look: "a black phone", count: 1 } },
    shots: [
      { n: 1, start: 0, end: 3, follows: "start", camera: "Medium shot from the side, still", who: { MAYA: "at frame left, facing ETHAN", ETHAN: "at frame right, facing MAYA" }, props: { phone: "in MAYA's right hand" }, action: [{ at: 0, do: "MAYA lowers the phone onto the table" }], lines: [{ who: "MAYA", start: 0.5, end: 2, say: "That was my guy friend.", how: "casual", mouth: "seen", proof: "her lips move from 0.5 s" }], sound: ["the phone clicks on the wood"] },
      { n: 2, start: 3, end: 4.5, follows: "continues", camera: "Close-up of ETHAN, still", who: { ETHAN: "in the centre, facing the camera" }, props: { phone: "not in the picture" }, action: [{ at: 3, do: "ETHAN raises one eyebrow" }], lines: [{ who: "ETHAN", start: 3.3, end: 4.1, say: "Guy friend?", how: "quiet, surprised", mouth: "seen", proof: "his lips move at 3.3 s" }], sound: [] },
      { n: 3, start: 4.5, end: 6, follows: "continues", camera: "Close-up of MAYA, still", who: { MAYA: "in the centre, facing the camera" }, props: { phone: "not in the picture" }, action: [{ at: 4.5, do: "MAYA HOLDS his look, still" }], lines: [], sound: [] },
    ],
  });
  const script = "That was my guy friend. Guy friend?";
  assert.deepEqual(check(plan(), script), { errors: [], warnings: [] });
  const p = prompt(plan());
  for (const [re, n] of [[/"Guy friend\?"/g, 1], [/only ONE phone/g, 1], [/Nobody speaks in this shot; MAYA's mouth stays closed/g, 1], [/Exactly 2 spoken lines/g, 1], [/ETHAN listens, mouth closed/g, 1], [/The phone is/g, 1]]) assert.equal((p.match(re) ?? []).length, n, String(re));
  const bad = (change, re, sc = script) => { const x = plan(); change(x); const e = check(x, sc).errors; assert.ok(e.some((m) => re.test(m)), `${re} not in ${JSON.stringify(e)}`); };
  bad((x) => { x.shots[2].lines = [{ who: "MAYA", start: 4.6, end: 5.4, say: "Guy friend?", how: "surprised", mouth: "seen" }]; }, /same words as in shot 2/);
  bad((x) => { x.shots[1].start = 3.4; }, /starts at 3.4 but the shot before ends at 3/);
  bad((x) => { x.shots[1].lines[0].end = 5; }, /outside the shot/);
  bad((x) => { x.shots[0].lines[0].end = 0.7; }, /drops lines this fast/);
  bad((x) => { x.shots[1].lines[0].who = "MAYA"; }, /isn't in "who"/);
  bad((x) => { x.shots[1].lines = []; }, /differ from script.txt at word 6/);
  bad((x) => { delete x.shots[1].props.phone; }, /say where it is/);
  bad((x) => { x.shots[1].props.phone = "in ETHAN's hand"; x.shots[0].action = [{ at: 0, do: "MAYA smiles warmly" }]; }, /without an action that moves it/);
  bad((x) => { x.shots[1].action = [{ at: 3, do: "ETHAN walks" }]; }, /direction/);
  bad((x) => { x.shots[1].action = [{ at: 3, do: "raises one eyebrow" }]; }, /name who/);
  bad((x) => { x.cast.ETHAN.voice = x.cast.MAYA.voice; }, /same voice/);
  bad((x) => { x.shots[0].action.push({ at: 1, do: "ETHAN stands up" }); }, /forgets the speaker/);
  { const x = plan(); x.shots[0].who.ETHAN = "at frame right in the foreground, seated, his back to the camera"; x.shots[0].action[0].while_speaking = true; assert.doesNotMatch(prompt(x), /ETHAN listens|0s: while still speaking/); }
  { const x = plan(); x.shots[0].action.push({ at: 1, do: "ETHAN stands up", quiet: true }); assert.deepEqual(check(x, script).errors, []); assert.match(prompt(x), /meanwhile, calmly, ETHAN stands up/); }
  bad((x) => { x.look = "real"; }, /never has animated/);
  bad((x) => { x.shots[0].camera = "Medium shot, a banner behind them"; }, /never go into the picture/);
  bad((x) => { x.seconds = 40; }, /whole number from 4 to 30/);
  bad((x) => { x.shots[0].action.push({ at: 1, do: "ETHAN folds his napkin" }); }, /forgets the speaker/);
  bad((x) => { x.shots[0].action.push({ at: 1, do: "MAYA drinks from her glass" }); }, /speaker's mouth/);
  bad((x) => { x.shots[2].action = [{ at: 4.5, do: "MAYA talks to the waiter" }]; }, /only goes into "lines"/);
  bad((x) => { x.shots[2].sound = ["ETHAN's voice echoes"]; }, /only go into "lines"/);
  bad((x) => { x.shots[0].lines[0].mouth = "off screen"; }, /is in the picture/);
  bad((x) => { x.shots[0].who.MAYA = "at frame left, her back to the camera"; }, /can't be seen/);
  bad((x) => { x.shots[1].action.push({ at: 3.5, do: "ETHAN starts to stand up" }); }, /during "ETHAN starts to stand up"/);
  bad((x) => { x.shots[1].props.phone = "on the table"; x.shots[2].props.phone = "in ETHAN's left hand"; }, /without an action that moves it/);
  bad((x) => { x.shots[0].action.push({ at: 1, do: "ETHAN, still seated, waves both arms" }); }, /forgets the speaker/);
  bad((x) => { x.shots[0].action.push({ at: 1, do: "A waiter beside MAYA drops a tray" }); }, /forgets the speaker/);
  bad((x) => { delete x.cast.MAYA.age; }, /give the age/);
  bad((x) => { delete x.cast.MAYA.height; }, /give the height/);
  bad((x) => { x.cast.MAYA.look = "a petite woman with a brown bob and a green dress"; }, /draw a child/);
  bad((x) => { x.style = "3D animated look, characters with large expressive eyes"; }, /draws the adults as children/);
  bad((x) => { x.shots[0].lines[0].proof = ""; }, /shows who speaks/);
  bad((x) => { x.shots[0].props.phone = "one in MAYA's hand and one on the table"; }, /two places/);
  bad((x) => { x.shots[0].action = [{ at: 0, do: "MAYA smiles warmly" }]; x.shots[2].props.phone = "in ETHAN's left hand"; }, /without an action that moves it/);
  bad((x) => { x.shots[0].who.MAYA = "at frame left, seated, facing ETHAN"; x.shots[2].who.MAYA = "standing by the door, facing left"; }, /without an action that does it/);
  bad((x) => { x.shots[1].follows = "start"; }, /only for it/);
  bad((x) => { x.ending = "fade to black on MAYA"; }, /last picture/);
  bad((x) => { x.ending = "ETHAN at the door"; }, /isn't in the last shot/);
  bad((x) => { x.seconds = [6, 27]; }, /gives 2 clip/);
  bad((x) => { for (const y of x.shots) y.lines = []; }, /no lines/, null);
  const good = (change, sc = script) => { const x = plan(); change(x); assert.deepEqual(check(x, sc).errors, []); return prompt(x); };
  good((x) => { x.shots[2].action[0].do = "MAYA crosses her arms"; });
  good((x) => { x.shots[0].action.push({ at: 1, do: "MAYA sits still" }, { at: 1.2, do: "ETHAN looks at her, still" }); });
  for (const d of ["MAYA sits still", "MAYA leans back", "MAYA HOLDS the pose, standing", "MAYA does one back squat, hips below the knees"]) good((x) => { x.shots[2].action = [{ at: 4.5, do: d }]; });
  good((x) => { x.shots[0].action = [{ at: 0, do: "MAYA smiles warmly" }]; x.shots[0].props.phone = "on the table"; x.shots[2].props.phone = "on the table, screen dark"; });
  const split = good((x) => { x.shots[1].lines = [{ who: "ETHAN", start: 3.8, end: 4.5, say: "Guy", how: "quiet", mouth: "seen", proof: "his lips move at 3.8" }]; x.shots[2].lines = [{ who: "ETHAN", start: 4.5, end: 5, say: "friend?", how: "quiet", mouth: "off screen", runs_on: true, proof: "his voice, she is on screen" }]; });
  assert.match(split, /Exactly 2 spoken lines/); assert.match(split, /"Guy" The sentence runs on over the cut/);
  const street = good((x) => { x.shots[1].follows = "new place"; x.shots[1].place = "A dark street outside"; });
  assert.match(street, /Same place as the shot before: A dark street outside/);
  const r = review(plan());
  assert.equal(r.lines.length, 2); assert.equal(r.lines[1].voice, "low"); assert.match(r.md, /no others/);
  const two = plan(); two.seconds = [4, 6]; two.shots = [{ ...two.shots[1], n: 0, start: 0, end: 4, action: [{ at: 0, do: "ETHAN raises one eyebrow" }], follows: "start", lines: [] }, ...plan().shots.map((s, i) => ({ ...s, clip: 2, follows: i ? s.follows : "later" }))];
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
  const out = path.join(flag("out") ?? "review", `clip${clip}`), r = review(plan, clip);
  if (fs.existsSync(`${out}.md`)) { console.error(`${out}.md is already there; go on with it`); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}.md`, r.md);
  fs.writeFileSync(path.join(out, "lines.json"), JSON.stringify(r.lines, null, 1));
  console.log(`${out}.md, ${path.join(out, "lines.json")} (${r.lines.length} lines, planned times)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
