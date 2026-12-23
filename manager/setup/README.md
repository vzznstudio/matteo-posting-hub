# Setting up the system manager on the server

It is a normal, full Claude Code session with remote control, run as root under the Claude login the server already has
(Matteo's account). Its limits are rules in its `CLAUDE.md`, not locks: it can do what root can. Mohitaksh chose this on
23 December 2026. The panel still refuses whatever isn't on the manager's list, for its own key.

**1. Install.** Put this folder, with `manager/hub.mjs` and the manager's `CLAUDE.md` (kept in the project's files, not in this
repository), in `/root/manager-setup`, then `bash /root/manager-setup/install.sh`. The runner's `.env` can be passed as `RUNNER_ENV=`.

**2. Trust the folder, once.** In `/srv/matteo-manager`, in a terminal: `claude`, accept the folder, `/exit`.

**3. Start.** `systemctl enable --now matteo-manager`. "Matteo's System Manager" appears in the Claude app, under Code, on the account
the server is signed in with.

**4. Try it in the chat:** "Cosa esce oggi?" matches the panel. "Aggiungi una pagina al pannello" is turned down, with a message for
Mohitaksh. "Post on the GTA account" is turned down. A change to a post is described first and waits for a yes.

**Read its chats:** `/root/.claude/projects/-srv-matteo-manager/*.jsonl`, one file per chat. Claude Code deletes them after 30 days
unless `cleanupPeriodDays` says otherwise.
**Update:** put the new files in the folder and run `install.sh` again. New chats use them; `systemctl restart matteo-manager` for the service itself.
Skills go in `skills/<name>/SKILL.md` here.
**Stop:** `systemctl disable --now matteo-manager`.
