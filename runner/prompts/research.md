# Job: weekly research

Find this week's best reels to remake and put them on the panel for Matteo to approve.

1. Load the `viral-scout` skill and follow its pipeline. Its `accounts.json` lists the tracked accounts; each entry also carries a `niche` that matches a niche in `context.json` (`niches`); an entry without one is skipped. If no entry has a niche, `fail` with "no reference accounts per niche in viral-scout/accounts.json". Collect, then score.
2. If `ig.mjs` stops with exit code 3 (login wall, checkpoint, rate limit, halt): `fail` the job with its STOP line. Never retry it, never run `resume`.
3. Per niche, take the best shortlisted reels, at most 8 per niche. Watch each one (subagents, one reel each), run `cuts.mjs`, and write the brief from viral-scout's brief template. The remake swaps only the character: same story, beats, cut timing and style; settings may change. Over 60 s: rewrite to under 60 s with the same information. Never reuse the source's music.
4. For each kept reel:
   - Upload its video: `node <hub client> upload <watch/download/video.mp4> --reference` -> `{"id"}`.
   - Write a JSON file and send it with `node <hub client> reference <file>`:
     `{ "url", "niche", "handle", "views", "medianViews", "multiple", "likes", "postedAt", "caption", "summary", "brief", "score", "clipMediaId", "source": "scout", "status": "pending" }`
     `summary` is two or three plain lines on what happens. `brief` is the whole brief markdown. `score` is the opportunity score.
5. `note` after each niche. `done` with how many references per niche.
