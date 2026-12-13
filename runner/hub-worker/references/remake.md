# Remake an approved reel for one character

`reference` is the viral reel (its reference group is `reference.niche`); people call it `#<reference.num>`, so start every note with that number. `group` is who it is for: `group.mix` (its reference groups and shares), `group.sheets` (character sheet image URLs; set only while the group has its sheets turned on in the hub), `group.character` (who appears: Soul ID, element or a description), `group.plan` (Planner: `model`, `length`). `job.slotAt` is when it posts.

Our video comes out clean: no text in the picture except the subtitles we add at the end, no logos, no watermarks, no handles, nothing carried over from the source's screen.

Look of our video: cartoon reference groups (`reference.niche` like `cartoons`) make animated videos. Every other group (drama, nutrition, workout, wellness...) makes photoreal live action, even when the source is animated. See "Animated source, real video" below.

What stays: the story, its beats, the order and length of the shots, the camera framing, the pacing, the kind of ending. What changes: who is in it (this group's character, or for cartoons a new cast), and details that make it ours (setting variant, props, colours). Not a new idea: this reel already proved itself.

## 1. Get the reel and its shots

1. Download it for analysis only (never as generation input): `yt-dlp --cookies /root/.claude/skills/viral-scout/data/cookies.txt -o src.mp4 "<reference.url>"` (no cookies file: `node /root/.claude/skills/viral-scout/scripts/ig.mjs cookies` once).
2. Exact cuts: `node /root/.claude/skills/viral-scout/scripts/cuts.mjs src.mp4` -> `shots.json`. A shot that is clearly two shots: rerun with `--threshold=0.15`.
3. Frames per shot: `node <skill_dir>/scripts/frames.mjs src.mp4 --shots shots.json --out frames --dense 4`. That gives each shot's first, middle and last frame, plus 4 frames a second inside each shot so movement and direction show. Read them shot by shot.
4. Pacing sheet: `ffmpeg -i src.mp4 -vf "fps=4,scale=216:-1,drawtext=text='%{pts\:flt}':x=6:y=6:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.6,tile=10x5" -frames:v 1 pacing.jpg` (more tiles for longer reels). From it write `beats.md`: every beat with its start and end time, and every hold (a moment where nothing moves much, often 0.5-1.5 s: a hug, a look, a held reaction). Camera angle changes inside one cut count as beats too. Speech: only if the reel has spoken words, `/root/hub-runner/whisper/bin/python <skill_dir>/scripts/subs.py --transcribe src.mp4 > speech.json` (words with times); most cartoons have none.
5. Not ours: while reading the frames, list in `beats.md` under "Not ours" every piece of on-screen text in the source: its subtitles or captions, watermarks, logos, @handles, app or platform marks, text stickers, end cards. None of it goes into a prompt, a reference image or our video. Describe the scene, never the text on it.

## Animated source, real video

Workout, nutrition, wellness and drama sources are often animated (3D or 2D figures, stick men, a lone machine on a plain background). Our version is real:

- **People:** the group's character from its sheets, a real human with a real human body: natural proportions, skin texture, hair, sweat where it fits. Keep the build the sheets show; never the cartoon's shapes (big head, tiny legs, exaggerated muscles). Other people: real humans too.
- **Place:** a complete real location, never an object floating on a plain background. A lat pull-down on a white void becomes a real gym: the machine among other machines and racks, rubber floor, mirrors, gym lighting (overhead panels, some warm practical light), a few people training in the soft-focus background. A kitchen tip becomes a real kitchen, a stretch a real living room or studio. Same place in every shot.
- **Objects:** real equipment and food, with real materials (steel, cable, padding, plates with numbers blurred, no brand names), used the right way: correct grip, posture and range of motion for the exercise, safe form.
- **Camera:** real camera language for the same framing as the source: handheld phone or tripod at gym height, real depth of field, natural light falloff.
- **Missing look:** the sheets don't show the gym outfit or the angle a shot needs -> make it with Seedream 5.5 (`references/sheets.md`), photoreal, in that location's light.
- **Review:** reject a render where anyone or anything still looks animated, plastic or CGI, where the background is empty or a void, or where the form is wrong.

## 2. Continuity sheet before any prompt

Fill `references/continuity.md` for every shot, in `continuity.md` in the working folder. This is what stops the classic waste: a man walking home toward the door rendered walking away from it, then hugging at the door in the next cut. Every movement gets a start place, an end place and a direction relative to the camera and to the other characters. Check each shot starts where the previous one ended. `note` when it is done.

## 3. Prompt

Build it with `references/magi.md`. Total length = the source's (Magi renders 4-30 s per clip; longer sources: see magi.md). Pacing is 1:1 with the source: every beat at the same time, every hold as long as in `beats.md`. Length = the source's, to the whole second (12.4 s -> 12 s); never shorten a short reel to a round number, that squeezes the holds. A source over 60 s is condensed to under 60 s (at most 55 s), keeping every beat, and holds stay at least 0.5 s. Each shot line restates who is where and which way they move, in the continuity sheet's words. Who appears: `group.sheets` not empty -> follow `references/sheets.md`: pick the sheets that fit the shots, make any missing outfit or angle with Seedream 5.5, and pass the picked set as `image_references`, mapped by name in the cast line. `group.sheets` empty -> no sheet, even if `group.character` links one (the sheets are turned off): use `group.character`'s Soul ID, element or description, or for cartoons a new cast.

Spoken words: when the source has speech, write our own lines for it (the same meaning, beats and timing, in our words, in the source's language) and save them in `script.txt`: only the words spoken, in order, no speaker names or directions. They go in the prompt's audio part and later become the subtitles.

## 4. Render and review

1. `estimate_video_cost`, note the figure, then `generate_video` (`jobs_wait` between notes).
2. Download the render to `render.mp4`. Side by side, shot by shot: `node <skill_dir>/scripts/frames.mjs compare src.mp4 render.mp4 --shots shots.json --out compare`. Check against the continuity sheet:
   - every beat present, in order, at about the same time;
   - every movement in the right direction, every character entering and leaving from the right side;
   - the character matches the group's sheet in every shot; cast consistent across shots;
   - no text anywhere in the picture: no subtitles, captions, letters, signs, logos, watermarks or brand marks, corners included (`compare` frames, plus a look at the render's first and last second);
   - no extra limbs or melted faces in close-ups.
3. One problem shot: fix its line (say what was wrong, plainly: "he walks TOWARD the camera and the door, his back to the street") and re-render once. Text or a logo in the render: re-render once with the no-text line moved to the start of the style part and the shot that showed it rewritten without the thing that invited it (a sign, a screen, a phone). Never blur or crop it away. Still wrong, or several shots wrong: `fail` with what went wrong and the render's link, so a person decides.

## 5. Text and file

1. Subtitles: every video where someone speaks gets them; a video with no spoken words gets none (most cartoons, music-only workout clips). `/root/hub-runner/whisper/bin/python <skill_dir>/scripts/subs.py render.mp4 script.txt subbed.mp4 --lang <language>`. It times our `script.txt` to the render's audio and burns plain white subtitles in ZT Nature Medium (no outline, no shadow, no box; short lines of up to 5 words), a third up from the bottom (clear of the app buttons). Elegant or old-fashioned stories may use `--font "ZT Formom"` (serif) instead. Exit 3 = no speech in the render: no subtitles. `"text": "heard"` in its output means the render says other words than the script: the subtitles follow what is said; check they read well. Look at 2-3 frames of `subbed.mp4`: one short line, readable, not over a face.
2. Final file: 9:16, H.264 + AAC (`ffmpeg -i subbed.mp4 -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 192k final.mp4`; `render.mp4` when there are no subtitles).
3. Caption in `caption.txt` and a title, both written fresh with `references/captions.md` (never the source's caption).

## 6. Log, upload, schedule

1. `generation.json`: `{ "model", "duration", "seed", "prompt", "imageRefs", "sheetsUsed", "variants", "costCredits", "renders": [{ "url", "review": "ok" | "<what was wrong>" }], "script": "<script.txt>", "subtitles": true | false, "continuity": "<the sheet>", "caption" }`, then `<hub> result <jobId> generation.json`.
2. `<hub> upload final.mp4` -> `{"id"}`.
3. `<hub> post <jobId> <id> --caption-file caption.txt --title "<title>"`. That schedules it on every platform of the group at its slot and marks the job done.
4. Higgsfield out of credits or down: `defer` 120. A character group with no `group.sheets` and nothing in `group.character`: `fail` and say "add a character sheet on the Character sheets page, or a description".
