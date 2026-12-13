# Job: research one reference group

Find the reels worth remaking for one reference group and put them on the Research page for Matteo to pick from.
This job does research only: never download, brief or generate a video.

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
5. Drop every reel the hub already has: `node <hub client> known`. Keep the best remaining reels: at least 12 (fewer only if research found fewer), at most 20. Prefer several accounts over one account's whole catalogue.
6. Do not download, watch or brief anything: Matteo watches the reels in the panel and picks. For each kept reel, write a JSON file with `{ "url", "niche": <referenceGroup>, "handle", "views", "likes", "medianViews", "multiple", "postedAt", "caption", "source": "scout", "status": "pending" }` (numbers and caption straight from `data/shortlist.json` and `data/snapshots.jsonl`; leave out what isn't there, never guess) and send it with `node <hub client> reference <file>`.
7. Add every reel you sent to viral-scout's `data/briefed.json`.
8. `done` with: accounts read, reels read, references sent, and the 5 accounts viral-scout's `data/candidates.json` reached by the most paths (new accounts Matteo could add).
