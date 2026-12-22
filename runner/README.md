# Runner: Claude Code on the VPS

The hub decides **when** work is due (Research page, Pipeline tab). This folder runs it: cron starts
`run.mjs` every 5 minutes; when the hub has a due job, it starts a fresh headless Claude Code session
(`claude -p`) with the job's instructions from `prompts/`. One job at a time. Claude reports back
with `hub.mjs`; the runner only steps in when Claude crashes, times out, or hits a usage limit.

| Job | When | What Claude does |
|---|---|---|
| research | Sunday 00:30 (Italy), or "Run research now" | viral-scout: collect, score, watch, brief; puts references on the Research page |
| brief | a reel added by link | watch it, cut times, brief, score |
| generate | Sun for Mon+Tue, Tue for Wed+Thu, Wed for Fri+Sat, Thu for Sun (or at once if approved late) | Higgsfield video for one character, subtitles, caption; scheduled at the Planner slot |

## Setup (once, on the VPS)

On Matteo's VPS it runs as root, using the Claude Code already logged in there.

1. (Optional) a separate user.
2. Claude Code: `npm install -g @anthropic-ai/claude-code`, then `claude` and log in with Matteo's Max account (a person does this).
3. Higgsfield in Claude Code: add the Higgsfield MCP server with `claude mcp add` and finish its login (a person does this). Check with `claude mcp list`.
4. Skills in `~/.claude/skills/`: `viral-scout`, `watch`, and `hub-worker` (this repo's `runner/hub-worker`: how every job is done).
5. Copy this folder to `~/runner`, then `~/runner/.env`:
   ```
   HUB_URL=https://matteopostinghub.vzzn.studio
   AGENT_TOKEN=<the hub's runner token>
   ```
6. Permissions: `run.mjs` pre-allows `Bash Read Write Edit Glob Grep Skill Agent WebFetch TodoWrite mcp__claude_ai_Higgsfield` (override with `RUNNER_ALLOWED_TOOLS` in `.env`). Optional `CLAUDE_MODEL`.
   Unattended login: `claude setup-token`, then `CLAUDE_CODE_OAUTH_TOKEN=<token>` in `.env`; a normal login can end after a few days.
7. `node ~/runner/run.mjs --check` must print the claude version and `hub: OK`.
8. `crontab -e`: `*/5 * * * * cd ~/runner && node run.mjs >> ~/runner/runner.log 2>&1`

Each job's files and Claude's full output stay in `~/runner/work/<date>-<kind>-<id>/` (`claude.log`).

## Library music

`music.mjs` picks a free-to-use song for workout and wellness reels and mixes it in: normal volume when nobody speaks,
`voiceVolume` (30%) under a voice. It needs `~/runner/music/`: `library.json` (the music sheet's JSON; only songs with a
`path` to a downloaded file count), the audio files, and `config.json`: `{"on": true, "voiceVolume": 0.3, "niches": ["male workout", "female workout", "wellness and diet"]}`.
No `config.json` or `"on": false`: off, everything works as before. `hub.mjs` adds the credit line to the caption and logs
each use in `music/used.jsonl`; `node music.mjs log` shows it.

After each job `chat.mjs` sends its Claude chat to the panel (Research > Pipeline > Chat), without images and with
secrets replaced. `node chat.mjs --all` sends every chat the hub does not have yet. The full files stay in
`~/.claude/projects/`; keep them longer than Claude's default 30 days with `"cleanupPeriodDays": 365` in `~/.claude/settings.json`.
