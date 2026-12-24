# Rendering with Higgsfield Muse Video 2.0

Meta's model, used for every video since 23 Dec 2026 (Mohitaksh). Sources: Higgsfield's model page and its Muse guide. The speech and prop rules come from our own renders: write what you learn in the job's `generation.json` review.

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
2. **Cast:** one sentence per character in capitals: hair, outfit, build, one prop, and, when they speak, their voice, clearly unlike the others' (`MAYA's voice: a young woman's, light and high. ETHAN's voice: a man's, low and calm.`). With `group.sheets`: `Use the reference images exactly for face, body shape and proportions: image 1 is NAME (front face), ...`, in the order of `image_references`.
3. **Shots:** `Shot 1 (0-2.1s): <framing and camera position>, <who is where>, <one action with its direction>.` One line per shot from `beats.md`, the same times, with a hard cut between them. It follows time codes closely, so give every beat and every hold its time (`they HOLD the hug still from 4.0 to 5.5s`). Actions are a short ordered chain of verbs. Show a feeling through the body ("her shoulders drop, she looks away"), not by its name. Direction words from the continuity sheet: "walks TOWARD the camera and the front door".
   Props: count each prop that moves and say where it is in every shot, also where it no longer is: `There is only ONE phone. Shot 2: she picks it up from the table; the table now has no phone on it.` Putting it down is its own timed action. Cuts: write `Hard cuts only, no fades, no fade to black.` When the source fades, we add the fade with ffmpeg.
   Spoken lines go in the shot where they are said, not in a list of their own: see "Speech" below.
4. **Audio:** always written, because sound is always made. Tie each effect to what makes it ("the door clicks as it shuts"), then a little music: `soft <mood> background music, low under the voices` (or the source's kind of music when it has its own). Without speech: `No spoken words.` With speech: `Exactly 9 spoken lines, each said once, only by the character named in its shot, in that character's own voice.` Don't write the lines a second time here.

## Speech: the right voice, from a moving mouth

On #249 the woman said a line in the man's voice, right after he had said the same words, and she sat with a still mouth through a line of hers while he folded his napkin and stood up. So, before writing the prompt, fill `speech.md`, one row per line of `script.txt`: number, words, speaker, start and end, shot, is the speaker's face in the picture, what everyone else does meanwhile. Then write each line into its shot like this:

`Shot 6 (13.8-15.9s): close-up of MAYA, facing the camera. 14.0-14.6s: MAYA speaks, her lips moving with the words, in MAYA's own light, high voice, surprised: "Guy friend?" ETHAN is not in this shot and is silent.`

- **Words:** exactly as in `script.txt`, in quotes, once in the whole prompt, with the time and the delivery from `beats.md`. Descriptions in English; name the language of the lines when it isn't English. Spoken only, never shown as text. Write the pauses too. Lines that don't fit in 30 s at the source's speed: two clips.
- **Whose voice:** name the speaker and their voice in every line, not only in the cast.
- **Whose mouth:** say in every line that the speaker's lips move, and that the others keep their mouths closed and listen.
- **The same words said by two characters:** the riskiest case. Write both and keep them apart: `ETHAN says "Guy friend?" in his low voice. Then, after the cut, MAYA repeats it in her own high voice, not his.`
- **A line while someone else acts:** the model animates the action and forgets the speaker. Write the speaker first, as the main action of that moment, and the other's action after it as a small one: `22.0-24.6s: MAYA looks up at ETHAN and speaks, her lips moving through the whole line: "Wait, ..." Meanwhile ETHAN quietly stands up.`
- **The speaker's face:** when the source shows it, it stays visible for the whole line, turned enough to see the mouth, with nothing in front of it. A line in a wide shot: give the speaker's place in the frame. When the source shows the listener instead, say so: `MAYA's voice from off screen; ETHAN listens, mouth closed.`
- **Cuts:** a line starts and ends inside one shot, as in the source. When the source cuts in the middle of a line, split the line at the cut and name the speaker again in the second shot.

Read the finished prompt once against `speech.md`: every line there once, with its speaker, voice, lips and time. Only then quote and render. After the render: the speech check in `references/remake.md`, step 4.2.

## Longer than 30 seconds

Two clips, one after the other, cut at a scene change. Start the second only when the first is finished and its file is good.

- The second opens in a new place or time: `mode: "generate"` again, with the same style, cast and voice words and the same `image_references`.
- The second goes on in the same scene: `mode: "video_extend"`, the first clip's Higgsfield job id as the one `video_references`. It returns only the new part. Its quote may count the first clip's seconds too: note the figure.

Only our own render may go in as a video reference, never the source reel.

## What breaks renders

- Seen on the first one (#249): a second phone appeared, one line was missing, one was said twice, one came in the wrong voice, one from a still mouth, and it faded to black before the last shot.
- Too many actions: it drops some and invents others. Up to about 6 shots in 15 s, 17 in 30 s; more than that: two clips.
- Hands using objects, fast action, faces and bodies that drift: keep the grip and the contact in plain words, and name every defining feature in every shot.
- Any sign, banner, label, screen or book title: leave them out.
- A movement without a direction, a relationship that can be misread ("the puppy is a stray, not hers"), a twist resting on a subtle detail: say it, and show it in a close-up.
- `failed`, `nsfw` or `ip_detected`: read the error, change the prompt (ip_detected usually means a look-alike of a film character), and say so in a note before spending again.
- Several clips: render them one after the other, never at once, starting with the clip most likely to be refused (words about the body, digestion, flesh, skin, undressing, injury, or a child in danger), unless the second extends the first. Refused twice as `nsfw`: `fail` the job right away and name the likely words; the hub gives the slot to another reel. Never reword the script to get past the filter.
