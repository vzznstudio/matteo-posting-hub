# The shot plan

The video model fills every gap with a guess: who speaks, whose voice, where a prop went, how a shot ends. So nothing goes to it from memory or in free prose. Everything you saw in the source goes into `plan.json` first, a script checks the plan, and the prompt is written by that script from the plan. The finished render is reviewed against the same plan.

```
node <skill_dir>/scripts/plan.mjs check plan.json script.txt      # lists what is open or contradicts; fix the plan until it says "plan ok"
node <skill_dir>/scripts/plan.mjs prompt plan.json script.txt > prompt.txt      # with two clips: --clip 1, --clip 2
node <skill_dir>/scripts/plan.mjs review plan.json --out review      # the checklist for the render
```

Never render from a prompt that this script didn't write, and never edit `prompt.txt` by hand: change the plan and write it again. A video without speech has no `script.txt`: leave it out.

## plan.json

```json
{
  "look": "cartoon",
  "seconds": 6,
  "language": "English",
  "style": "Soft 3D animated film look, natural motion",
  "place": "A small restaurant at night, round table with a white cloth, window behind ETHAN",
  "light": "a warm lamp above the table",
  "music": "soft piano",
  "ending": "MAYA's face in close-up, still",
  "cast": {
    "MAYA": { "look": "a woman of 25 with a brown bob, green dress, slim", "voice": "a young woman's voice, light and clear", "pitch": "high" },
    "ETHAN": { "look": "a man of 28 with short black hair, white shirt, tall", "voice": "a man's voice, low and calm", "pitch": "low" }
  },
  "props": { "phone": { "look": "a black phone", "count": 1 } },
  "shots": [
    {
      "n": 1, "start": 0, "end": 3, "follows": "start",
      "camera": "Medium shot from the side, eye level, still",
      "who": { "MAYA": "at frame left, seated, facing ETHAN", "ETHAN": "at frame right, seated, facing MAYA" },
      "props": { "phone": "in MAYA's right hand" },
      "action": [ { "at": 0, "do": "MAYA lowers the phone onto the table" } ],
      "lines": [ { "who": "MAYA", "start": 0.5, "end": 2, "say": "That was my guy friend.", "how": "casual, a small smile", "mouth": "seen" } ],
      "sound": [ "the phone clicks on the wood" ]
    }
  ]
}
```

- `look`: `cartoon` for cartoon reference groups, `real` for every other one. `seconds`: whole seconds, 4-30. Two clips: `"seconds": [28, 27]`, `"clip": 2` on the second clip's shots, and each clip's times start at 0. The plan covers the whole video, so both clips share one cast, one place and one set of props.
- `references`, only with character sheets: the sentence that maps the images to the names (see the model's file).
- `follows`: `start`, `continues` (same place, no time gap), `new place` (then with its own `place`) or `later`.
- `camera`: framing, position, movement. `shows`: what is in the picture when nobody is.
- `who`: only the people visible in that shot. Where in the frame (left, right, centre, near, far), standing or seated, and which way they face, relative to a person or a landmark.
- `action`: a short chain, one thing each, in order, each with its second. Name who does it. A movement has a direction in the frame AND toward a landmark: "HUSBAND walks from left to right TOWARD the door". A hold is an action: "they HOLD the hug, still". Feelings show in the body: "her shoulders drop, she looks away".
- `props`: every object that is held, moved or matters to the story, with how many exist. In every shot: where each one is, or "not in the picture". It changes place only through an action that names it.
- `lines`: in the shot where they are spoken, with the words of `script.txt`. `mouth`: `seen` when the source shows the speaker's face, `off screen` when it shows someone or something else. `how`: the delivery.
- `sound`: effects tied to what makes them. `[]` when there are none.

## Filling it in

Look, don't assume: every value comes from the 10 fps sheets, the shot frames and the transcript. Something you can't see: look at more frames of that moment. The check refuses words like "maybe" and "something".

1. Shots and times from `shots.json`. A shot starts where the previous one ended, unless the source cuts to a new place or time.
2. People and positions, then movements, then props, shot by shot. Name what is between people and where each one looks. Mark the twist and its second.
3. Speech last, with the sound's timing AND the picture together: for each line, which face is on screen at that moment, and does that mouth move? A voice that runs on over the next picture in the source is not a second line: split it at the cut, first part `seen`, second part `off screen`, with the words divided between them.
4. One main thing per moment. The model animates an action and forgets a speaker, so someone else's big movement (standing up, walking off) goes before or after the line. When the source really does both at once, mark that action `"quiet": true`.
5. The same words twice are refused, because the model likes to echo a line. When the source really has them twice, `"again": true` on the second one, each with its own speaker, voice and shot.
6. More than 6 shots in 15 s or 17 in 30 s, or lines that don't fit their time: two clips, cut at a scene change.

What the check can't see: whether the plan is true. Before you write the prompt, go through the source's 10 fps sheets once more with the plan beside them, shot by shot, and correct what differs.
