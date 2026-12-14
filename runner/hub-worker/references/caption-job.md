# Caption job: a post went out without a caption or title

Someone posted a video from the Create page without writing a caption and/or a title. TikTok refuses a post with no caption, and YouTube needs a title. `post` in the context has the files (`post.media[].url`), what is already written (`post.caption`, `post.title`: fill only the empty ones) and the platforms.

1. Download the video (`curl -s -o v.mp4 <url>`) and look at it: `ffmpeg -i v.mp4 -vf "fps=1,scale=240:-1,tile=5x4" -frames:v 1 sheet.jpg` and read the sheet. If someone speaks, `/root/hub-runner/whisper/bin/python <skill_dir>/scripts/subs.py --transcribe v.mp4` tells you what about.
2. Write, plainly and briefly, in the language of the video (English when there are no words):
   - caption: one short, common line about what happens or the mood, then 3-5 fitting hashtags, e.g. `Morning routine at the gym 💪` + `#gym #fitness #fyp`. Nothing clever, no promises, no calls to comment or DM, no tool names, no @mentions.
   - title: under 70 characters, no hashtags, at most one emoji.
3. `<hub> caption <jobId> caption.txt --title "<title>"` (caption.txt holds the caption). It fills only what is still empty and sends the post to the platforms again. Your work ends there: do not call `done`.

No Higgsfield, no credits: this job only watches and writes. If the video can't be downloaded, write a neutral caption (`New video ✨` + `#fyp #foryou #trending`) and a title from the account's name.
