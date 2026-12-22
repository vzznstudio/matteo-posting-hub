# Rendering with Higgsfield MAGI-2

From the cartoon-reel-engine skill's tested settings (Higgsfield connector).

| Param | Value |
|---|---|
| `model` | `magi_2` (or the group's `plan.model` when it names another) |
| `duration` | the source's length, 4-30 s per clip |
| `resolution` | `1080p` |
| `aspect_ratio` | `9:16` |
| `generate_audio` | `true` (music and effects come with the video) |
| `enhance_prompt` | `false` (the shot list is the control) |
| `medias` | `group.sheets` not empty: `image_references` with the set picked in `references/sheets.md` (at most 10), imported with `media_import_url`; a start image can't be combined with references |

About 37.5 credits per 15 s. Always quote first.

## Prompt, four parts in order

1. **Style:** cartoon groups: the source's look in plain words. Every other group: photoreal live action, whatever the source looks like (`Photorealistic live-action video, real people with natural skin texture, shot on a phone in a real gym under overhead gym lighting, shallow depth of field, vertical 9:16.`); never words like animated, 3D, cartoon or illustrated. Either way, always ending with `No on-screen text, subtitles, captions, logos, watermarks or brand names.` (e.g. `Soft 3D animated short film, vertical 9:16, warm evening light, soft depth of field, expressive cartoon faces. No on-screen text, subtitles, captions, logos, watermarks or brand names.`). Never describe the source's subtitles, watermark, logo, handle or any text on its screen. Never name a studio's characters; "Pixar-style" only as a look label.
2. **Cast:** one sentence per character in capitals: hair, outfit, build, one prop. With `group.sheets`: `Use the reference sheet exactly for face, proportions and outfit: image 1 is NAME.`
3. **Shots:** `Shot 1 (0-2.1s): <framing>, <who is where>, <one action with its direction>.` One line per shot from `beats.md`, the same times. Write every hold in capitals with its length (`they HOLD the hug still for 1.5 seconds`), and open the style line with the pace (`Slow, gentle, warm pacing: let every moment breathe`). Without that MAGI rushes through the actions. Direction words from the continuity sheet: "walks TOWARD the camera and the front door", "turns from facing the window to facing her".
4. **Audio:** with a library song in voice mode (`music.json` has `"mode": "voice"`): `Audio: clean voice only, no music, no background score, <1-2 quiet sound effects>.`, because the song is mixed in afterwards. Otherwise always a little music: `Audio: soft <mood> background music, low under the voice (or the source's kind of music when it has its own), <1-2 sound effects>.` Without speech: `..., no spoken words.` When the source has speech: every line of `script.txt` word for word, each with who says it, its exact start and end time, and the delivery from `beats.md` (`0.0-2.1s: STELLA says fast and punchy, stressing PROTEIN and GUAVA: "The fruit with the most protein is guava."`), and the pauses between lines as in the source. Spoken only, never shown as text.

## What breaks renders

- More than about 8 shots in 15 s: beats get skipped. Long sources with many shots: two clips cut at a scene change, the second continuing the first's last frame.
- Any sign, banner, label, screen or book title: gibberish lettering. Leave them out.
- Features not mentioned drift (a beard disappears): name every defining feature, every shot.
- A movement without a direction: the model picks one, often the wrong one.
- A relationship that can be misread: say it ("the puppy is a stray, not hers").
- A twist resting on a subtle physical detail: it may not show; make it visible in a close-up.
- `failed`, `nsfw` or `ip_detected`: read the error, change the prompt (ip_detected usually means a look-alike of a film character), and say so in a note before spending again.
- Several clips: render them one after the other, never at once, starting with the clip most likely to be refused (words about the body, digestion, flesh, skin, undressing, injury, or a child in danger). Start the next only when it passed, so no credits go into half a video. Refused twice as `nsfw`: `fail` the job right away and name the likely words; the hub gives the slot to another reel. Never reword the script to get past the filter.
