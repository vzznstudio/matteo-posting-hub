# Research one reference group

Research only: never download, watch, brief or generate a video. Matteo watches the reels in the panel and picks.

`job.payload`: `referenceGroup` (the group's name; tag every reference with it as `niche`), `handles` (read exactly these), `by` (`views` = most viewed wins; `outlier` = most above its account's normal). `referenceGroups` lists each group's posting groups.

1. Load the `viral-scout` skill. `node scripts/ig.mjs preflight` (in its folder). Exit code 3: `fail` with the STOP line.
2. Collect all handles in ONE call (viral-scout allows few collect runs a day): `node scripts/ig.mjs collect --handles=<all, comma-separated>`. Run it in the background and keep sending notes; about 1.5 min per account. A STOP mid-run: keep what was collected, carry on with it, and say so in the done line.
3. Log every reel read: `node scripts/score.mjs finds --handles=<same>`, then `<hub> result <jobId> data/finds.json`.
4. Rank the last 30 days (always first): `by` = `views`: `node scripts/score.mjs rank --by=views --days=30 --handles=<same> --top=<3 × pick, at least 30> --per-account=3` (each account's top 3 reels at most). `by` = `outlier`: `node scripts/score.mjs rank --days=30` and keep only these handles.
5. Drop what the hub already has: `<hub> known`. Keep the best remaining `job.payload.pick` reels (10 when not set); several accounts rather than one account's whole catalogue.
6. Deep pass, only when step 5 leaves fewer than `pick` (the accounts haven't posted enough new hits since earlier weeks): the proven past hits. First copy `data/shortlist.json` to `shortlist-30d.json` (the deep rank overwrites it). `node scripts/ig.mjs collect --handles=<same> --reels=90` (a second collect run: still one call, in the background, with notes), then `node scripts/score.mjs rank --by=views --days=90 --handles=<same> --top=30 --per-account=3`, drop `<hub> known` again, and take the most viewed: up to 10 (`deepTop`), at most what's still missing to reach `pick`. This pass always ranks by views, whatever `by` says: the biggest reels of the last 90 days, often millions. A STOP or the daily run limit: skip it and say so in the done line.
7. For each, a JSON file `{ "url", "niche": <referenceGroup>, "handle", "views", "likes", "medianViews", "multiple", "postedAt", "caption", "source": "scout", "status": "pending" }` from `data/shortlist.json` and `data/snapshots.jsonl` (leave out what isn't there, never guess), sent with `<hub> reference <file>`.
8. Add every reel you sent to viral-scout's `data/briefed.json`.
9. `done` with: accounts read, reels read, references sent (how many from the last 30 days and how many from the 90-day pass), and the 5 accounts viral-scout's `data/candidates.json` reached by the most paths (accounts Matteo could add).
