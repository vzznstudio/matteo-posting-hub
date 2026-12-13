# Character sheets: pick the best, fill the gaps

`group.sheets` holds the character's sheet images (up to 20, set on the hub's Character sheets page). It is only there while the sheets are turned on. MAGI-2 takes at most 10 image references, and fewer, well-chosen ones hold the face better than many. So every remake picks its own set.

## 1. Look at every sheet

Download each URL to `sheets/01.png`, `sheets/02.png` ... and look at all of them (one contact sheet is enough: `ffmpeg -i sheets/%02d.png -vf "scale=320:-1,tile=5x4" -frames:v 1 sheets/all.jpg`). In `sheets.md` in the working folder, one line per sheet: what it shows (face close-up / half body / full body / turnaround), the angle (front, 3/4, profile, back), the outfit, the expression, and anything odd (wrong style, a second person, text on it).

## 2. Pick for this video

Read the shot list (`beats.md`, `continuity.md`). Pick 3-6 sheets, never more than 10 in total with any other references:

1. Always one clear front face of the character (the identity anchor). Two if the face is small in most shots.
2. One full body in the outfit the video needs.
3. Each angle the shots need that the face sheet doesn't cover (profile for a side walk, back for walking away).
4. Matching expression sheets only if the video lives on one (crying, laughing).

Skip near-duplicates, sheets in a different art style, and sheets with other people in them. With several characters: the main character's sheets first, then one per other character. Write the picked files and why in `sheets.md`, and `note` it.

## 3. Missing outfit or angle: make it with Seedream 5.5

When a shot needs something no sheet shows (an outfit from the source reel: swimwear, a winter coat, a uniform, pyjamas; an angle: back, profile, from above; a prop held in a set way), make one image for it:

- `generate_image` with `model: "seedream_5_5"`, `resolution: "2k"`, `aspect_ratio: "9:16"` (full body) or `"3:4"` (half body), `medias`: the 1-3 best sheets as `image_references` (front face first).
- Prompt: `Same character exactly: same face, proportions, hair, skin tone and art style as the reference. Change only: <the outfit / the angle / the pose>. Full body, plain light grey background, even soft light, no text.`
- 1.5 credits each; at most 3 per video. Quote with `estimate_image_cost` first, as with every spend.
- Check it against the face sheet before using it: same face shape, eyes, hair and colouring, same art style. Drifted: one retry with the drift named in the prompt, then drop it and use the closest sheet.
- A good variant goes into the picked set in place of the sheet it improves on (still at most 10).

List each variant in `generation.json` `variants`: `{ "for": "<what it adds>", "prompt", "jobId", "url", "used": true|false }`, and the picked sheets in `sheetsUsed` (their URLs, in reference order).

## 4. Map them in the prompt

In the cast line, say which image is what: `Use the reference images exactly for face, proportions and outfit: image 1 is NAME (front face), image 2 is NAME full body in the winter coat, image 3 is NAME from the back.` The order of `image_references` is the order you name them.
