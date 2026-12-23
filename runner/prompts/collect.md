# Job: read the carousel reference accounts

Reading only: nothing is made, posted, liked or followed. Do not load `hub-worker`.

1. `job.payload.handles` are the accounts to read, exactly these. The collector and how to use it are in `/root/carousel-auto/AUTOMATION.md`, under "Collecting references".
2. Run it once for all of them, in the background, and send a note at least every 10 minutes.
3. It stops by itself on a login wall, a checkpoint or a rate limit. Keep what it read, never run it again in this job, and `fail` with its STOP line when nothing was read.
4. Send what was read with `<hub client> result <jobId> <file>`, a JSON object `{ "accounts": [...], "carousels": [...] }`. `accounts` lists every account you got to, spelled exactly as in `job.payload.handles`, also one that is private, gone or has no carousels; an account the run never reached stays out and is read another day. `carousels` has, for each carousel its link, account, date, number of slides, likes, comments, how many times its account's normal that is, and its hook. Leave out what is not there; never guess.
5. `done` with: accounts read, carousels read, and the three that did best against their own account's normal, with why in a few words.
