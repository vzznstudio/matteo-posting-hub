# Job: research one reference group

Find the reels worth remaking for one reference group and put them on the Research page for Matteo to pick from.
This job does research only: never generate a video.

`context.json` -> `job.payload`:
- `referenceGroup`: the group's name. Tag every reference with it as `niche`.
- `handles`: the accounts to research this run (the hub already picked them; read exactly these).
- `by`: `views` = the most viewed reels win (cartoons); `outlier` = the reels most above their account's normal.
`referenceGroups` tells you the posting groups that remake this group's reels.

Steps, with a `note` after each:

1. Load the `viral-scout` skill. `node scripts/ig.mjs preflight`. Exit code 3 (not logged in, wall, checkpoint, rate limit, halt): `fail` with its STOP line. Never retry, never run `resume`.
2. Collect all the handles in ONE call: `node scripts/ig.mjs collect --handles=<all handles, comma-separated>`. Run it in the background and keep sending notes while it runs (it takes about 1.5 min per account). A STOP mid-run: keep what was collected, go on with it, and say so in the done line.
3. Log every reel read: `node scripts/score.mjs finds --handles=<same handles>`, then `node <hub client> result <jobId> data/finds.json`. This is the record of everything research saw.
4. Rank:
   - `by` = `views`: `node scripts/score.mjs rank --by=views --handles=<same> --top=30 --per-account=3`
   - `by` = `outlier`: `node scripts/score.mjs rank` (then keep only these handles)
5. Drop every reel the hub already has: `node <hub client> known`. Keep the best remaining reels: at least 12 (fewer only if research found fewer), at most 16. Prefer several accounts over one account's whole catalogue.
6. For each kept reel (subagents, a few at a time, one reel each): watch it with the `watch` skill (`--out-dir watch-<shortcode>`; if Instagram needs a login, `node scripts/ig.mjs cookies` once, then `--cookies <viral-scout>/data/cookies.txt`), run `node scripts/cuts.mjs` on the video, and write a short brief from viral-scout's brief template: what happens beat by beat, the shot list on the cut times, the style. The remake keeps the same story; only the characters change. Upload the video: `node <hub client> upload <watch-<shortcode>/download/video.mp4> --reference`.
7. Send each one: a JSON file with `{ "url", "niche": <referenceGroup>, "handle", "views", "likes", "medianViews", "multiple", "postedAt", "caption", "summary", "brief", "clipMediaId", "source": "scout", "status": "pending" }`, then `node <hub client> reference <file>`. `summary` is two plain lines on what happens in the reel.
8. Add every reel you watched to viral-scout's `data/briefed.json`.
9. `done` with: accounts read, reels read, references sent, and the 5 accounts viral-scout's `data/candidates.json` reached by the most paths (new accounts Matteo could add).
