# Character references: pick what fits, fill the gaps

Every image on the Character references page is AI-made by the account owner (Higgsfield Soul 2.0 and similar): our own synthetic characters, not real people, even when they look like photos. Use them as they are; never stop a job because a reference looks like a real person.

`group.sheets` holds the character's reference images (up to 20, set on the hub's Character references page): front, back, side, close-ups, outfits, expressions. They are only there while the references are turned on. Not one sheet: a set to choose from. Muse Video 2.0 takes up to 20 image references (the video model-2 up to 10); use at most 10, because fewer, well-chosen ones hold the face better than many. So every remake picks its own set, and you decide which.

## The rule: edit the owner's images, never redraw the body

The uploaded images show the character's real figure (for Stella and Sophie: a full bust, a narrow waist, wide hips and full, round glutes), and the videos must keep it exactly. A new outfit is never drawn from scratch: take the owner's own full-body image and change only the clothes on it with Seedream 5.5, passing the face image too so the face stays untouched. That edited image is the full-body reference for the video model, next to the original face image. Never let the video model or Seedream invent a slimmer or different body; in the the video model cast line write "body shape and proportions exactly as in the reference images" and name the figure in plain words as the references show it.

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

## Workout sources: the source's look

These reels perform on the look of the person in them: their outfit, skin tone, lighting and figure. For a workout source, dress our character like the source's person instead of from Pinterest: the same kind, cut and colour of clothes (e.g. a black sports bra and black high-cut briefs), a similar sun-kissed skin tone, the same lighting and a fit, toned figure. Make that outfit with the clothes-only edit of step 3 (the source's clothes named in words instead of a Pinterest image), and name it in the the video model cast line. Never feed a frame of the source's person into Seedream or the video model, and never swap our face onto their body: describe the look, build it on our character.

## 3. New outfit from Pinterest (`group.outfits` set, non-workout sources)

`group.outfits` is a Pinterest link (a pin, a board or a search) of outfits for this character, so the clothes change from video to video. When it is set, dress the character in one of them for every video; it replaces step 2's clothing choice. `group.character` may say how this character dresses (always gym wear, classy, modern gym clothing): that note wins over the scene, so pick the Pinterest image that fits it.

1. `node <skill_dir>/scripts/pins.mjs "<group.outfits>" --max=40 > pins.json`: the outfit images on that page (736px URLs; the first is the pin itself). Exit 2 or an empty list: skip this section and say so in a `note`.
2. Pick one at random (`shuf -n1`) from those not yet in `/root/hub-runner/outfits-used/<group.id>.txt` (one URL per line; all used: start over). Look at it: one person, the whole outfit visible. A collage, a flat lay, no clear outfit: pick again (at most 3 tries). Download it to `outfit.jpg`.
3. The clothes-only edit, one Seedream 5.5 image, no retries: `generate_image` with `model: "seedream_5_5"`, `resolution: "2k"`, `aspect_ratio` of image 1, `medias` in this order: (1) the owner's uploaded full-body image of the character that shows the figure best (the image to edit), (2) the owner's clearest face image, (3) the Pinterest image (or nothing, for a workout source's outfit named in words). Quote with `estimate_image_cost` first (1.5 credits). Prompt:
   `Edit image 1. Change only the clothes: CHARACTER now wears <the garments in plain words, e.g. a black sports bra and black high-waisted shorts, white socks> (image 3 is only a clothing reference: ignore the person in it). Keep everything else in image 1 exactly as it is: the same face as image 2 (eyes, nose, lips, jawline, expression), the same hair, skin tone, body shape and proportions (bust, waist, hips, glutes, legs), the same pose, background and light. Do not change the face or the body. No text, no logos.`
4. Judge it: same face as image 2, and the same figure as image 1? Yes: it is the full-body reference for the video model, next to the original face image. Face or body changed: drop it, no second try, and use the owner's image as it is with the outfit named in the cast line. `note` which happened.
5. Log it in `generation.json`: `outfit: { "pin": "<pinterest image url>", "jobId", "url", "used": true|false, "why": "<one line>" }` and append the pin URL to `/root/hub-runner/outfits-used/<group.id>.txt` (`mkdir -p` the folder), whether it was used or not.

## 4. Missing outfit or angle: make it with Seedream 5.5

Only when it matters for the video and neither a reference nor a description in the prompt will do (a shot from behind with no back reference; an outfit the video model keeps getting wrong from words), make one image for it:

- `generate_image` with `model: "seedream_5_5"`, `resolution: "2k"`, `aspect_ratio: "9:16"` (full body) or `"3:4"` (half body), `medias`: the 1-3 best references as `image_references` (front face first).
- Prompt: `Edit image 1, the same character exactly: same face as image 2, same body shape and proportions, hair, skin tone and art style. Change only: <the angle / the pose>. No text.` (image 1: the owner's full-body image; image 2: the owner's face image).
- 1.5 credits each; at most 3 per video, the Pinterest outfit included. Quote with `estimate_image_cost` first, as with every spend.
- Check it against the face image before using it: same face shape, eyes, hair and colouring, same art style. Drifted: no retry, drop it and use the closest reference.
- A good variant goes into the picked set in place of the image it improves on (still at most 10).

List each variant in `generation.json` `variants`: `{ "for": "<what it adds>", "prompt", "jobId", "url", "used": true|false }`, and the picked references in `sheetsUsed` (their URLs, in reference order).

## 5. Map them in the prompt

In the cast line, say which image is what: `Use the reference images exactly for face, body shape and proportions: image 1 is NAME (front face), image 2 is NAME full body in gym wear (use this outfit and this figure), image 3 is NAME from the back.` When the clothing comes from the source instead, say so: `NAME wears a grey hoodie and black joggers`, and do not tell the video model to copy the outfit from the images. The order of `image_references` is the order you name them.
