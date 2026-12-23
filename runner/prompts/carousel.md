# Job: make one daily carousel, in English and Italian

For this job, do not load `hub-worker` and spend no Higgsfield credits. The playbook is `/root/carousel-auto/AUTOMATION.md`: read it first and work in that folder's way, with this job's folder for the files. Never change anything in `/root/claude/carousel`.

## What `context.json` gives you

- `carousel`: its number, day and time. `feedback` set means Matteo's side sent it back: `previous` is what they saw, and the note is the first thing to fix. Keep the idea unless the note is about the idea.
- `carousels`: everything made before, newest first, with format, cover style, hook, feedback and the numbers it got. Every feedback line counts for this carousel too.
- `carouselAccounts`: the reference accounts. What was collected from them is in `/root/carousel-auto`.

## The idea

1. Start from a carousel that already did far better than its own account's normal. Rebuild what made it work (the hook, the promise, the order of the slides) with Matteo in it. A reference gives the topic and at most a similar slide structure; never copy its pictures or its sentences.
2. Skip any topic in `carousels`, also said in other words. Do not use the format or the cover style of the last six.
3. Learn from the numbers in `carousels`: lean towards what got saves and shares. Few numbers prove nothing, so do not read much into two or three posts.

## The look

- New and original every time, in the trained style and close to b.i.g.noah: Matteo on almost every slide, full-screen scenes, few words.
- Bold colour on every slide: strong saturated backgrounds, coloured light on Matteo, and Matteo popping out of the slide. Never plain, white, grey or dull, however tidy that looks: it has to catch the eye in the feed. The palettes and the way to do it are in the style section of the playbook.
- The day's first carousel (the earliest `slotAt` of its `day`) is made just like Matteo's own published ones. The others are unique ideas with their own structure. All of a day's carousels share the same strong colour look.
- Never a yellow or yellowish look overall, whatever the reference looks like.
- The drawn style of menuntold is allowed for at most two carousels a calendar month (check `coverStyle` and `inspiredBy` in `carousels`), with Matteo's character photos attached like always. Put "menuntold style" in `coverStyle`.

## The pictures

- About 5 generated pictures per carousel, 6 at most: the Codex allowance has to last the whole week and Matteo may use the same account. Use one picture over two slides, a crop, or a designed HTML slide for the others.
- Every picture is made with Codex, and every picture gets Matteo's character photos attached, the face photos included. The hub refuses a carousel where one picture was made without them. If a slide needs no person, build it in HTML or crop it from a picture made with the photos attached.
- Look at every picture at full size next to the face photos before you use it: same face, right hands, no invented text or logos. Make a bad one again, at most twice; after that change the scene.
- Words are never in the picture. They are HTML on top, so English and Italian share the same pictures.

## The text

- Speech in a picture is drawn like a real comic, never as plain rounded boxes with a small triangle: inked, slightly uneven balloons, comic lettering in capitals, tails that curve to the speaker's mouth, bold on the word that is stressed, and a different shape for a shout, a thought and a narrator's box. The dialogue tells the story and is short and funny; a fact is something a character says, not a lecture. Read all slides in a row: each one must make you want the next.
- 8 to 10 slides, the same number in both languages. The last slide has a call to action written for this topic.
- Write the Italian as an Italian would say it, not as a translation. Check that the longer Italian lines still fit.
- Every number or health claim goes in `claims` with the link of a page you opened for this carousel and that really says it. The skill's table of safe claims is not a source. No source, no claim. No promises to cure, no advice to stop a medicine, nothing that shames a body.
- Look at every finished slide at full size, in both languages: nothing cut off, nothing over the face, readable on a phone.

## Hand it in

Write `result.json` in the job folder (slide paths are absolute, JPEG, 1080x1350, in order):

```json
{
  "topic": "", "format": "", "coverStyle": "",
  "hookEn": "", "hookIt": "",
  "titleEn": "at most 90 characters", "titleIt": "at most 90 characters",
  "captionEn": "at most 2200 characters with hashtags", "captionIt": "",
  "slidesEn": ["/…/en-01.jpg"], "slidesIt": ["/…/it-01.jpg"],
  "inspiredBy": [{ "url": "", "handle": "", "likes": 0, "multiple": 0, "whatWeTook": "" }],
  "claims": [{ "text": "", "source": "" }],
  "images": [{ "file": "", "refs": ["the photos really attached, by file name"] }]
}
```

`images` lists what the generator's own log says was attached, never what you meant to attach.

Then `<hub client> carousel <jobId> <result.json>`. It uploads the slides, and the hub waits for a yes or schedules it. This ends the job, so do not call `done`. If the hub refuses, it says why: fix that and send it again.

Codex out of allowance: `defer` until its limit resets (at most 300 minutes at a time) and say so. Never switch to another image tool.
