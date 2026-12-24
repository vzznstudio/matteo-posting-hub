# Rendering with Higgsfield Muse Video 2.0

Meta's model, used for every video since 23 Dec 2026 (Mohitaksh). Sources: Higgsfield's model page and its Muse guide. What our own renders teach goes into the plan's check or into a general rule here.

| Param | Value |
|---|---|
| `model` | `muse_video_2_0` |
| `mode` | `generate`; `video_extend` only for a second clip, see below |
| `duration` | the source's length, whole seconds, 4-30 per clip |
| `aspect_ratio` | `9:16`, always written: the default is 16:9 |
| `medias` | `group.sheets` not empty: `image_references` with the set picked in `references/sheets.md`, imported with `media_import_url` |

It has no `resolution` (always 720p), no `generate_audio` (sound is always on), no `enhance_prompt`, no `seed`, and no first or last frame. Don't send those.

Credits: always quote first. On 23 Dec 2026 it was 1 credit a second (15 for 15 s), a launch price that may end any day; the regular price is reported as about 2.75 a second. The quote is what counts. When it is over 1 credit a second, say so in the `note` ("Muse now costs X a second"), and go on.

## Prompt

`prompt.txt` comes from the shot plan (`references/plan.md`): fill in `plan.json`, pass the check, let the script write the prompt. What Muse needs in the plan's words:

- Concrete and plain. Say what is seen and heard, not how good it should look: words like "cinematic", "film grain", "8K" or "50mm lens" make it look plastic, and vague phrases are taken literally.
- `style`: cartoon groups: the source's look and its style of motion in plain words. Every other group: photoreal live action, whatever the source looks like (`Real live-action video, real people with natural skin texture, shot on a phone in a real gym`); never words like animated, 3D, cartoon or illustrated. `light`: where it comes from. Never name a studio's characters.
- `cast`: one sentence each: hair, outfit, build, and every feature that must not drift. With `group.sheets`, `references` says: `Use the reference images exactly for face, body shape and proportions: image 1 is NAME (front face), image 2 is NAME (full body)`, in the order of `image_references`.
- Times: Muse follows them closely, so every beat and every hold gets its second.
- Sound is always made. `music`: `soft <mood> background music`, or the source's kind of music when it has its own. Descriptions in English; `language` names the language of the lines.
- Voices: clearly unlike each other, and named in words (`a man's voice, low and calm`).
- Nothing about the source's subtitles, watermark, logo, handle or any text on its screen.

## Longer than 30 seconds

Two clips, one after the other, cut at a scene change. Start the second only when the first is finished and its file is good.

- The second opens in a new place or time: `mode: "generate"` again, written from the same plan (`--clip 2`), with the same `image_references`.
- The second goes on in the same scene: `mode: "video_extend"`, the first clip's Higgsfield job id as the one `video_references`. It returns only the new part. Its quote may count the first clip's seconds too: note the figure.

Only our own render may go in as a video reference, never the source reel.

## What breaks renders

- Whatever the plan leaves open or puts at the same moment: a line lands in the wrong mouth or voice or is echoed after the cut, a prop doubles, an ending fades and shows a leftover shot.
- Too many actions: it drops some and invents others. Up to about 6 shots in 15 s, 17 in 30 s; more than that: two clips.
- Hands using objects, fast action, faces and bodies that drift: keep the grip and the contact in plain words, and name every defining feature in every shot.
- Any sign, banner, label, screen or book title: leave them out.
- A movement without a direction, a relationship that can be misread ("the puppy is a stray, not hers"), a twist resting on a subtle detail: say it, and show it in a close-up.
- `failed`, `nsfw` or `ip_detected`: read the error, change the prompt (ip_detected usually means a look-alike of a film character), and say so in a note before spending again.
- Several clips: render them one after the other, never at once, starting with the clip most likely to be refused (words about the body, digestion, flesh, skin, undressing, injury, or a child in danger), unless the second extends the first. Refused twice as `nsfw`: `fail` the job right away and name the likely words; the hub gives the slot to another reel. Never reword the script to get past the filter.
