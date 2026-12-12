# Job: make one video for one character and schedule it

`reference` is the approved viral reel with its brief. `group` is the character this video is for: `group.character` says who appears (Higgsfield Soul ID / element / description), `group.plan` is the Planner's choice (`model`, `length` in seconds). `job.slotAt` is when it posts.

1. Read the brief. Rewrite every shot's prompt for this character: the same story, beats, shot count and cut timing; only the character changes. The setting may change; Higgsfield invents it anyway. Never put the source's people, music or frames into a generation.
2. Generate the shots with the Higgsfield tools, using `group.plan.model`. Video models render short clips: one generation per shot, or per group of shots that fit one clip. Check each result: wrong character, broken hands or faces, or text drawn in the image -> regenerate that shot once.
3. Edit with ffmpeg: join the shots on the brief's cut times, 9:16, H.264 + AAC, no source audio. Keep a clean master without subtitles as `master.mp4` in the working folder (reposts flip it and burn the subtitles again).
4. If the reel has speech or on-screen text (nutrition videos do), burn the subtitles into a copy: `final.mp4`. Otherwise `final.mp4` is the master.
5. Write the caption in `caption.txt`: the language the source used, short, a hook line, 3-5 relevant hashtags. Nothing that claims a health result the brief doesn't support.
6. Upload and schedule: `node <hub client> upload final.mp4` -> `{"id"}`, then `node <hub client> post <jobId> <id> --caption-file caption.txt`. This schedules it at the slot on every platform of the group and marks the job done.
7. If Higgsfield is out of credits or down: `defer` 120. If the character can't be produced (no Soul ID / element found): `fail` and say what's missing.
