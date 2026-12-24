# Rendering with Higgsfield MAGI-2

Only when the Planner names Magi for the group. Every other video: `references/muse.md`.

From the cartoon-reel-engine skill's tested settings (Higgsfield connector).

| Param | Value |
|---|---|
| `model` | `magi_2` |
| `duration` | the source's length, 4-30 s per clip |
| `resolution` | `1080p` |
| `aspect_ratio` | `9:16` |
| `generate_audio` | `true` (music and effects come with the video) |
| `enhance_prompt` | `false` (the shot list is the control) |
| `medias` | `group.sheets` not empty: `image_references` with the set picked in `references/sheets.md` (at most 10), imported with `media_import_url`; a start image can't be combined with references |

About 37.5 credits per 15 s. Always quote first.

## Prompt

`prompt.txt` comes from the shot plan (`references/plan.md`), as for Muse; the notes on its words are in `references/muse.md`. MAGI rushes through actions: open `style` with the pace (`Slow, gentle, warm pacing: let every moment breathe`) and write every hold in capitals with its length (`they HOLD the hug still for 1.5 seconds`).

## What breaks renders

- More than about 8 shots in 15 s: beats get skipped. Long sources with many shots: two clips cut at a scene change, the second continuing the first's last frame.
- Any sign, banner, label, screen or book title: gibberish lettering. Leave them out.
- Features not mentioned drift (a beard disappears): name every defining feature, every shot.
- A movement without a direction: the model picks one, often the wrong one.
- A relationship that can be misread: say it ("the puppy is a stray, not hers").
- A twist resting on a subtle physical detail: it may not show; make it visible in a close-up.
- `failed`, `nsfw` or `ip_detected`: read the error, change the prompt (ip_detected usually means a look-alike of a film character), and say so in a note before spending again.
- Several clips: render them one after the other, never at once, starting with the clip most likely to be refused (words about the body, digestion, flesh, skin, undressing, injury, or a child in danger). Start the next only when it passed, so no credits go into half a video. Refused twice as `nsfw`: `fail` the job right away and name the likely words; the hub gives the slot to another reel. Never reword the script to get past the filter.
