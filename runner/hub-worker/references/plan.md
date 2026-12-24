# The shot plan

The video model fills every gap with a guess: who speaks, whose voice, where a prop went, how a shot ends. So nothing goes to it from memory or in free prose. Everything you saw in the source goes into `plan.json` first, a script checks the plan, and the prompt is written by that script from the plan. The finished render is reviewed against the same plan.

```
node <skill_dir>/scripts/plan.mjs check plan.json script.txt      # lists what is open or contradicts; fix the plan until it says "plan ok"
node <skill_dir>/scripts/plan.mjs prompt plan.json script.txt > prompt.txt      # with two clips: --clip 1, --clip 2
node <skill_dir>/scripts/plan.mjs review plan.json --clip 1      # review/clip1.md: the checklist for the render
```

Never render from a prompt that this script didn't write, and never edit `prompt.txt` by hand: change the plan and write it again. A video without speech has no `script.txt`: leave it out. "look again" lines are not errors, but act on them unless the source shows otherwise.

## plan.json

```json
{
  "look": "cartoon",
  "speech": true,
  "seconds": 4,
  "language": "English",
  "style": "Soft 3D animated film look, natural motion",
  "place": "A small restaurant at night, round table with a white cloth, window behind ETHAN",
  "light": "a warm lamp above the table",
  "music": "soft piano",
  "ending": "MAYA's face in close-up, still",
  "cast": {
    "MAYA": { "age": 25, "height": "half a head shorter than ETHAN", "look": "a woman of 25 with a brown bob, green dress, slim", "voice": "a young woman's voice, light and clear", "pitch": "high" },
    "ETHAN": { "age": 28, "height": "half a head taller than MAYA", "look": "a man of 28 with short black hair, white shirt, tall", "voice": "a man's voice, low and calm", "pitch": "low" }
  },
  "props": { "phone": { "look": "a black phone", "count": 1 } },
  "shots": [
    {
      "n": 1, "start": 0, "end": 4, "follows": "start",
      "camera": "Medium shot from the side, eye level, still",
      "who": { "MAYA": "at frame left, seated, facing ETHAN", "ETHAN": "at frame right, seated, facing MAYA" },
      "props": { "phone": "in MAYA's right hand" },
      "action": [ { "at": 0, "do": "MAYA lowers the phone onto the table" } ],
      "lines": [ { "who": "MAYA", "start": 0.5, "end": 2, "say": "That was my guy friend.", "how": "casual, a small smile", "mouth": "seen", "proof": "her lips move from 0.5 s" } ],
      "sound": [ "the phone clicks on the wood" ]
    }
  ]
}
```

- `look`: `cartoon` for cartoon reference groups, `real` for every other one. `seconds`: whole seconds, 4-30. Two clips: `"seconds": [28, 27]`, `"clip": 2` on the second clip's shots, and each clip's times start at 0. The plan covers the whole video, so both clips share one cast, one place and one set of props.
- `speech`: `false` only when nobody says a word in the whole source. Then there are no lines and no `script.txt`. A yell, laugh or sob without words is an action or a sound, called "wordless": "RICK gives a wordless yell".
- `cast`: everyone seen or heard. Someone only heard, like a voice on a phone, gets `"unseen": true` and a voice, no look. `age` in years and `height` next to the others: cartoon women easily turn into children beside a man. A wife, girlfriend or mother is a grown woman, so nothing like "petite" or "large eyes" goes into `look` or `style`.
- `references`, only with character sheets: the sentence that maps the images to the names (see the model's file).
- `follows`: `start`, `continues` (same place, no time gap), `new place` (then with its own `place`) or `later`.
- `camera`: framing, position, movement. `shows`: what is in the picture when nobody is.
- `who`: only the people visible in that shot. Where in the frame (left, right, centre, near, far), standing or seated, and which way they face, relative to a person or a landmark.
- `action`: a short chain, one thing each, in order, each with its second. Name who does it. A movement has a direction in the frame AND toward a landmark: "HUSBAND walks from left to right TOWARD the door". A hold is an action: "they HOLD the hug, still". Feelings show in the body: "her shoulders drop, she looks away". When someone does something to another person who is in the picture, say what that person's face does: "MAYA's smile drops, eyes down".
- `props`: every object that is held, moved or matters to the story, with how many exist (a number, or `"many"` for a pile or a set). In every shot: where each one is, or "not in the picture". It changes place only through an action that names it.
- `lines`: in the shot where they are spoken, with the words of `script.txt`. `mouth`: `seen` when the source shows the speaker's face, `turned away` when the speaker is in the picture with the face hidden, `off screen` when someone or something else is shown. `proof`: what in the source shows who speaks. `how`: the delivery.
- `sound`: effects tied to what makes them. `[]` when there are none.

## Filling it in

Look, don't assume: every value comes from the 10 fps sheets, the shot frames and the transcript. Something you can't see: look at more frames of that moment. The check refuses words like "maybe" and "something".

1. Shots and times from `shots.json`. A shot starts where the previous one ended, unless the source cuts to a new place or time.
2. People and positions, then movements, then props, shot by shot. Name what is between people and where each one looks. Mark the twist and its second.
3. Speech last, with the sound's timing AND the picture together: for each line, which face is on screen at that moment, and does that mouth move? A voice that runs on over the next picture in the source is not a second line: split it at the cut, first part `seen`, second part `off screen` with `"runs_on": true`, and the words divided between them.
4. One main thing per moment. The model animates an action and forgets a speaker, so someone else's big movement (standing up, walking off) goes before or after the line. When the source really does both at once, mark that action `"quiet": true`, but only when it is small. A line said while its own speaker stands up or walks is easily lost: finish the line first, or mark the action `"while_speaking": true` when the source really shows both.
5. The same words twice are refused, because the model likes to echo a line. When the source really has them twice, `"again": true` on the second one, each with its own speaker, voice and shot.
6. More than 6 shots in 15 s or 17 in 30 s, more than 12 spoken lines in one clip, or lines that don't fit their time: two clips, divided at a cut where nobody is speaking. They cost the same as one.
7. A line that is too fast for its time starts a little earlier or runs into the pause after it. `"fast": true` only when the source really rattles it off and has no pause to use.
8. A spoken line needs at least 0.8 s of picture after it at the end of a clip, or the model leaves it out. When the source ends right on the last word, make the last shot and `seconds` one second longer, and cut that second off the render afterwards.
9. A face bent over a phone or turned down hides whether the mouth moves, and the model then keeps it closed. For such a line, write in `action` that the speaker looks up or that the lips are visible, as far as the source allows it.

What the check can't see: whether the plan is true. Before you write the prompt, go through the source's 10 fps sheets once more with the plan beside them, shot by shot, and correct what differs.
