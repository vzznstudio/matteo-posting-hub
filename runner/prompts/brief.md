# Job: watch a reel and write its brief

Matteo pasted this reel's link (`reference.url`, niche `reference.niche`).

1. Watch it with the `watch` skill. Keep the files in this job's working folder (`--out-dir watch`). If Instagram needs a login, use the cookies file from the `viral-scout` skill (`node <viral-scout>/scripts/ig.mjs cookies`, then `--cookies`). If the download still fails: `fail` with the reason.
2. Run viral-scout's `cuts.mjs` on the video for exact cut times.
3. Write the brief with viral-scout's brief template. The remake swaps only the character: same story, beats, cut timing and style; settings may change. Over 60 s: rewrite to under 60 s with the same information. Never reuse the source's music.
4. Score it (viral-scout opportunity score). The reel's views and the account's normal views: read them from the page if `viral-scout` can (`ig.mjs collect --handles=<account>` then `score.mjs rank`); otherwise leave them empty, don't guess.
5. Upload the video: `node <hub client> upload watch/download/video.mp4 --reference`.
6. Update the reference: a JSON file with `{ "id": <reference.id>, "summary", "brief", "score", "clipMediaId", "handle", "views", "medianViews", "multiple", "status": "pending" }`, sent with `node <hub client> reference <file>`.
7. `done`.
