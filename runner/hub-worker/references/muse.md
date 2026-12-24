# Rendering with Higgsfield Muse Video 2.0

Meta's model, used for every video since 23 Dec 2026 (Mohitaksh). Sources: Higgsfield's model page and its Muse guide. Not from our own renders yet: write what you learn in the job's `generation.json` review.

| Param | Value |
|---|---|
| `model` | `muse_video_2_0` |
| `mode` | `generate`; `video_extend` only for a second clip, see below |
| `duration` | the source's length, whole seconds, 4-30 per clip |
| `aspect_ratio` | `9:16`, always written: the default is 16:9 |
| `medias` | `group.sheets` not empty: `image_references` with the set picked in `references/sheets.md`, imported with `media_import_url` |

It has no `resolution` (always 720p), no `generate_audio` (sound is always on), no `enhance_prompt`, no `seed`, and no first or last frame. Don't send those.

Credits: always quote first. On 23 Dec 2026 it was 1 credit a second (15 for 15 s), a launch price that may end any day; the regular price is reported as about 2.75 a second. The quote is what counts. When it is over 1 credit a second, say so in the `note` ("Muse now costs X a second"), and go on.

## Prompt, four parts in order

Concrete and plain. Say what is seen and heard, not how good it should look: words like "cinematic", "film grain", "8K" or "50mm lens" make it look plastic, and vague phrases are taken literally.

1. **Style:** cartoon groups: the source's look and its style of motion in plain words. Every other group: photoreal live action, whatever the source looks like (`Real live-action video, real people with natural skin texture, shot on a phone in a real gym, overhead gym lights, vertical 9:16.`); never words like animated, 3D, cartoon or illustrated. Say where the light comes from. Always end with `No on-screen text, subtitles, captions, logos, watermarks or brand names.` Never describe the source's subtitles, watermark, logo, handle or any text on its screen. Never name a studio's characters.
2. **Cast:** one sentence per character in capitals: hair, outfit, build, one prop. With `group.sheets`: `Use the reference images exactly for face, body shape and proportions: image 1 is NAME (front face), ...`, in the order of `image_references`.
3. **Shots:** `Shot 1 (0-2.1s): <framing and camera position>, <who is where>, <one action with its direction>.` One line per shot from `beats.md`, the same times, with a hard cut between them. It follows time codes closely, so give every beat and every hold its time (`they HOLD the hug still from 4.0 to 5.5s`). Actions are a short ordered chain of verbs. Show a feeling through the body ("her shoulders drop, she looks away"), not by its name. Direction words from the continuity sheet: "walks TOWARD the camera and the front door".
   Props: count each prop that moves and say where it is in every shot, also where it no longer is: `There is only ONE phone. Shot 2: she picks it up from the table; the table now has no phone on it.` Putting it down is its own timed action. Cuts: write `Hard cuts only, no fades, no fade to black.` When the source fades, we add the fade with ffmpeg.
4. **Audio:** always written, because sound is always made. Tie each effect to what makes it ("the door clicks as it shuts"), then a little music: `soft <mood> background music, low under the voice` (or the source's kind of music when it has its own). Without speech: `No spoken words.` When the source has speech: every line of `script.txt` word for word, in quotes, once, each with who says it, its exact start and end time, and the delivery from `beats.md`: `0.0-2.1s: STELLA says fast and punchy, stressing PROTEIN and GUAVA: "The fruit with the most protein is guava."` Write the pauses too. Write the prompt's descriptions in English and name the language of the lines when it isn't English. Spoken only, never shown as text. Say how many lines there are: `Exactly 9 spoken lines, each said once, by the named speaker only.` Check that they fit, read at the source's speed plus the pauses; if they don't fit in 30 s, use two clips.

   **Who speaks.** The model puts a line in the wrong mouth or voice when the prompt leaves it open. For every line:
   - Give each speaker one voice in the cast (`MAYA: a woman's voice, mid-20s, clear and dry`; `JAKE: a man's voice, low and calm`) and repeat it at each line: `13.0-14.0s: JAKE, in JAKE's low male voice: "Guy friend?"`.
   - Put the speaker on screen in that line's shot, face visible, and say what both mouths do: `MAYA is speaking on camera, her lips move with every word; JAKE listens with his mouth closed.` The line starts and ends inside that shot: no cut to the listener halfway through a line.
   - A shot of someone who only listens or reacts has no line in it: `MAYA only stares at him, mouth closed, says nothing.`
   - Only when the source itself plays a line over another picture: write `JAKE is heard off screen, in JAKE's voice; MAYA's mouth stays closed.`
   - Words that two people say (he says "Guy friend", she asks "Guy friend?") are two lines, each with its own speaker, voice, time and shot. When only one of them says it in the source, add `MAYA never says these words.`
   Before you submit, read the prompt once per line: who says it, in whose voice, in which shot, is that face on screen, and are all other mouths closed. Any line without all five answers: fix the prompt first.

## Longer than 30 seconds

Two clips, one after the other, cut at a scene change. Start the second only when the first is finished and its file is good.

- The second opens in a new place or time: `mode: "generate"` again, with the same style, cast and voice words and the same `image_references`.
- The second goes on in the same scene: `mode: "video_extend"`, the first clip's Higgsfield job id as the one `video_references`. It returns only the new part. Its quote may count the first clip's seconds too: note the figure.

Only our own render may go in as a video reference, never the source reel.

## What breaks renders

- Seen on the first one (#249): a second phone appeared, one line was missing, one was said twice, and it faded to black before the last shot. She also said his line in his male voice, and one of her lines was heard while she only stared at him. After the render, compare its transcript with `script.txt` line by line, and for each line look at three frames inside its time: the right face is on screen and its mouth moves. Note each missing, doubled or wrongly placed line.
- Too many actions: it drops some and invents others. Up to about 6 shots in 15 s, 17 in 30 s; more than that: two clips.
- Hands using objects, fast action, faces and bodies that drift: keep the grip and the contact in plain words, and name every defining feature in every shot.
- Any sign, banner, label, screen or book title: leave them out.
- A movement without a direction, a relationship that can be misread ("the puppy is a stray, not hers"), a twist resting on a subtle detail: say it, and show it in a close-up.
- `failed`, `nsfw` or `ip_detected`: read the error, change the prompt (ip_detected usually means a look-alike of a film character), and say so in a note before spending again.
- Several clips: render them one after the other, never at once, starting with the clip most likely to be refused (words about the body, digestion, flesh, skin, undressing, injury, or a child in danger), unless the second extends the first. Refused twice as `nsfw`: `fail` the job right away and name the likely words; the hub gives the slot to another reel. Never reword the script to get past the filter.
