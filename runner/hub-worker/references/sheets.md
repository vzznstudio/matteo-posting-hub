# Character references: pick what fits, fill the gaps

`group.sheets` holds the character's reference images (up to 20, set on the hub's Character references page): front, back, side, close-ups, outfits, expressions. They are only there while the references are turned on. Not one sheet: a set to choose from. MAGI-2 takes at most 10 image references, and fewer, well-chosen ones hold the face better than many. So every remake picks its own set, and you decide which.

## 1. Look at every image

Download each URL to `sheets/01.png`, `sheets/02.png` ... and look at all of them (one contact sheet is enough: `ffmpeg -i sheets/%02d.png -vf "scale=320:-1,tile=5x4" -frames:v 1 sheets/all.jpg`). In `sheets.md` in the working folder, one line per image: what it shows (face close-up / half body / full body / turnaround), the angle (front, 3/4, profile, back), the outfit, the expression, and anything odd (wrong style, a second person, text on it).

## 2. Pick for this video

Read the shot list (`beats.md`, `continuity.md`) and what the person in the source wears. Pick 2-6 images, never more than 10 in total with any other references:

1. Always one clear front face of the character (the identity anchor). Two if the face is small in most shots.
2. Clothing, one of two ways:
   - A reference shows the same or a close outfit to the one the video needs (gym wear for a workout, a suit for an office scene): use it, full body if there is one.
   - None matches: use only face and body images for who it is, and describe the clothing from the source video in the prompt (same kind of garment, our colours). Never pass a reference in clothes that fight the scene (a ball gown in a gym).
3. Each angle the shots need that the face image doesn't cover (profile for a side walk, back for walking away), when a reference has it.
4. Matching expression images only if the video lives on one (crying, laughing).

Skip near-duplicates, images in a different art style, and images with other people in them. With several characters: the main character's images first, then one per other character. Write the picked files, and where the clothing comes from (a reference or the source), in `sheets.md`, and `note` it.

## 3. Missing outfit or angle: make it with Seedream 5.5

Only when it matters for the video and neither a reference nor a description in the prompt will do (a shot from behind with no back reference; an outfit MAGI keeps getting wrong from words), make one image for it:

- `generate_image` with `model: "seedream_5_5"`, `resolution: "2k"`, `aspect_ratio: "9:16"` (full body) or `"3:4"` (half body), `medias`: the 1-3 best references as `image_references` (front face first).
- Prompt: `Same character exactly: same face, proportions, hair, skin tone and art style as the reference. Change only: <the outfit / the angle / the pose>. Full body, plain light grey background, even soft light, no text.`
- 1.5 credits each; at most 3 per video. Quote with `estimate_image_cost` first, as with every spend.
- Check it against the face image before using it: same face shape, eyes, hair and colouring, same art style. Drifted: one retry with the drift named in the prompt, then drop it and use the closest reference.
- A good variant goes into the picked set in place of the image it improves on (still at most 10).

List each variant in `generation.json` `variants`: `{ "for": "<what it adds>", "prompt", "jobId", "url", "used": true|false }`, and the picked references in `sheetsUsed` (their URLs, in reference order).

## 4. Map them in the prompt

In the cast line, say which image is what: `Use the reference images exactly for face and proportions: image 1 is NAME (front face), image 2 is NAME full body in gym wear (use this outfit), image 3 is NAME from the back.` When the clothing comes from the source instead, say so: `NAME wears a grey hoodie and black joggers`, and do not tell MAGI to copy the outfit from the images. The order of `image_references` is the order you name them.
