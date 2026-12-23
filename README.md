# Matteo's Posting Hub

One composer that publishes to every channel in a group: Instagram, Facebook Page and YouTube through Postiz, TikTok through Postforme.

## Pages

| Page | What it does |
|---|---|
| `/` Create | Pick a group, choose **Reel** or **Carousel**, add media, caption, music (Instagram carousels only), then schedule, post now or save a draft. Live Instagram phone preview. |
| `/queue` | Upcoming and past posts. Drag to swap time slots, toggle a post off to pull it from every platform, edit the time once to move it everywhere. |
| `/gallery` | Every uploaded file. Move to the recycle bin, restore, or delete forever. |
| `/research` | Viral pipeline. **Reference groups**: one per niche, the viral accounts research watches, and the posting groups that remake them. **Review**: approve viral reels for all characters of a niche, one persona, or single groups. Picked reels wait in the **Pending queue** as cards: this week's, the ones waiting, and per profile whether each is posted (green) or still to post (red). With Autopilot on, new finds with enough views skip review and join the queue; the rest are saved for later. **Pipeline**: Claude's jobs. **Characters**: each group's niche, persona and character. |
| `/setup` | Group accounts (one box per brand), switch any account on or off (off: posts skip it, upcoming ones are pulled), refresh connected accounts, connect a new TikTok. Accounts another system handles (GTA clipping, `isOffPanel` in `src/lib/rules.ts`) are greyed out and locked off; they stay connected in Postiz and Postforme. |
| `/settings` | Recycle-bin timings (default: bin after 30 days, delete after 7), posting defaults. |

## How a post fans out

- One remote post per channel. Postiz IDs and Postforme IDs are stored on `PostTarget`.
- Editing a time: Postiz copies are deleted and recreated; Postforme copies are updated in place.
- Platform rules (`src/lib/rules.ts`): a reel is one video; a carousel is 2–10 items. YouTube skips carousels; Facebook and TikTok skip carousels that contain video.
- Statuses are checked every 5 minutes, and whenever the Queue opens.
- Stories (`src/lib/stories.ts`): when a post goes live on Instagram, a story follows on the same account a few minutes later, with the same video (its first minute) or a carousel's first picture. Switch: Settings, "Instagram story after every post". Posts published while it is off get none. Instagram doesn't let outside tools link a story to the post.

## Viral pipeline

Research finds reels that beat their account's normal views; Matteo approves them on `/research`; each approval takes the group's next free Planner slot and queues a generate job. Claude Code on the VPS does the work: see [runner/README.md](runner/README.md). Agent API: `/api/agent/*`, bearer token.

Posts on top of the weekly plan (a one-off, a series) are generate jobs, with their queue entry, at a time that isn't one of the group's Planner slots, so the planner still fills those. Put `"extra": true` in the job's payload to keep it counted as extra when the plan changes later, and `"credits": 90` when it won't cost what the Planner says a video costs. The Planner and Credits pages show them with their credits (`src/lib/extras.ts`).

`Settings.planner` also holds `priority` (folder ids, whose videos are made first) and `onlyDays` (`{"2026-12-24": [folder ids]}`: days kept for some folders). The Planner page shows both and doesn't edit them. Costs per video are what each group's finished videos really cost over the last 30 days (`src/lib/costs.ts`), or the price list until it has three. `/planner/carousels` is the carousels' own week, read only. `/planner/manual` is the week of the posts that don't come from research (`src/lib/manualPosts.ts`): made on the Create page, by the system manager or from a Drive folder. They never count in the video plan or its credits.

`/statistics` shows how those posts do on Instagram and YouTube and where to focus. `src/lib/statsData.ts` reads views and likes through Postiz every morning (`PostStat`, one row per post and day); `src/lib/stats.ts` compares topics and pages by their median post.

## Drive folders

"Post this Drive folder on Stella every 5 hours", asked for in chat: `hub.mjs folder-plan` reads a folder shared as "Anyone with the link" and returns the times, `book-folder` books them after a yes, `stop-folder` takes back what hasn't gone out. The hub copies one reel every 3 minutes (Postiz takes 90 new posts an hour) and books each as a normal post, so they are in the Queue. Missing captions are written a day before each reel. Code: `src/lib/driveBatch.ts`; how Claude uses it: `runner/schedule-folder/SKILL.md`.

## Deploy on Easypanel

1. **Postgres service**: create one, then copy its *internal* connection URL.
2. **App service**: Source = this GitHub repo, branch `main`, Build = **Dockerfile**.
3. **Environment**: copy `.env.example` and fill it in.
4. **Mounts**: add a volume mounted at `/data/uploads`. Without it, uploads vanish on redeploy.
5. **Domains**: point `matteopostinghub.vzzn.studio` at port `3000`.
6. Deploy. Migrations run automatically on boot.

## Local dev

```bash
npm install
cp .env.example .env   # fill in, DATABASE_URL can be any Postgres
npx prisma migrate deploy
npm run dev
npm test               # rule unit tests
```

Fonts (Editorial Today, Xenon Nue) are commercial licences and are bundled in `src/app/fonts`. Keep this repository private.

Feature roadmap (done / to do): [ROADMAP.md](ROADMAP.md)
