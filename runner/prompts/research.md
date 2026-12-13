# Job: weekly research

Find this week's best reels to remake and put them on the panel for Matteo to approve.

1. The accounts to watch are in `context.json` -> `referenceGroups`: each has a `name` (the niche), its `handles`, and the posting `groups` that remake it. Skip a reference group with no handles or no groups. If none is left, `fail` with "no reference group has both accounts and posting groups". Load the `viral-scout` skill and follow its pipeline, collecting the accounts of all reference groups in ONE call (viral-scout allows 2 collect runs a day): `node scripts/ig.mjs collect --handles=<all handles, comma-separated, at most 40>`, then `score.mjs rank`. Map each ranked handle back to its reference group. viral-scout's own `accounts.json` is not used for this. Tag every reference with its reference group's `name` as `niche`.
2. If `ig.mjs` stops with exit code 3 (login wall, checkpoint, rate limit, halt): `fail` the job with its STOP line. Never retry it, never run `resume`.
3. Never pick a reel twice. Before watching anything, run `node <hub client> known`: every shortcode in it was already found, approved or rejected in an earlier week, so drop those from the shortlist (viral-scout's `data/briefed.json` does the same on its side; add every reel you watch to it). Then, per reference group, take the best remaining reels, at most 8 per group. Watch each one (subagents, one reel each), run `cuts.mjs`, and write the brief from viral-scout's brief template. The remake swaps only the character: same story, beats, cut timing and style; settings may change. Over 60 s: rewrite to under 60 s with the same information. Never reuse the source's music.
4. For each kept reel:
   - Upload its video: `node <hub client> upload <watch/download/video.mp4> --reference` -> `{"id"}`.
   - Write a JSON file and send it with `node <hub client> reference <file>`:
     `{ "url", "niche", "handle", "views", "medianViews", "multiple", "likes", "postedAt", "caption", "summary", "brief", "score", "clipMediaId", "source": "scout", "status": "pending" }`
     `summary` is two or three plain lines on what happens. `brief` is the whole brief markdown. `score` is the opportunity score.
5. `note` after each reference group. `done` with how many references per group.
6. viral-scout also collects related accounts into `data/candidates.json`. In the `done` line, name the 5 candidates reached by the most paths per group, so Matteo can add them on the Reference groups tab.
