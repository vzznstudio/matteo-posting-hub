# Setting up the system manager on Contabo

For Mohitaksh's Claude, in a Remote Control session on the PC with SSH to the server. Nothing here restarts or changes the
script, Docker, OpenClaw or Tailscale. Don't start while a job is running, or within 10 minutes of a posting time.

**0. First:** the `system-manager` branch must be live on the panel. `curl -s -o /dev/null -w '%{http_code}' https://matteopostinghub.vzzn.studio/api/manager/see/today` answers 401 (404 means it isn't).

**1. Look** (changes nothing): `free -g; node -v; command -v node ffmpeg script iptables; stat -c %A /root; systemctl list-units 'hub*' --no-pager; ls /root/hub-runner/.env; id matteo-manager`.
The runner's folder may have another name; pass it as `RUNNER_ENV=`. Needs 3 GB of free memory and Node 20 or newer.

**2. Copy and install.** Put this folder, with `manager/hub.mjs` and the manager's `CLAUDE.md` (kept in the project's files, not in this repository), in `/root/manager-setup`, then `bash /root/manager-setup/install.sh`.

**3. Claude for this user, on a call with Matteo.** `sudo -iu matteo-manager`, then in `/srv/matteo-manager`:
   - `curl -fsSL https://claude.ai/install.sh | bash`, and `claude --version` (2.1.321 or newer, for `--settings`)
   - `claude auth login`: Matteo opens the link and signs in with **his** Claude account. A setup token or API key doesn't work with remote control.
   - `claude remote-control --settings /srv/matteo-manager/.claude/manager-settings.json --permission-mode default`: answer `y` to trust the folder and to enable remote control. When the link shows, press Ctrl+C.
   - `claude mcp list` shows "claude.ai Higgsfield". If it needs a sign-in: `claude mcp login "claude.ai Higgsfield" --no-browser`.

**4.** Compare the tool names with `manager-settings.json`: they must start with `mcp__claude_ai_Higgsfield__`. If Matteo's connector has another name, change the file, or the spending rules don't match.

**5. Check the limits** (before starting it):

    systemd-run --wait --pipe --collect -p User=matteo-manager -p NoNewPrivileges=yes -p ProtectSystem=strict -p ProtectHome=yes \
      -p ReadWritePaths="/srv/matteo-manager/work /var/lib/matteo-manager" -E HOME=/var/lib/matteo-manager /srv/matteo-manager/bin/check.sh

**6. Start:** `systemctl enable --now matteo-manager`. In Matteo's Claude app, under Code, a chat called "Matteo's System Manager" appears.

**7. Try it in the chat, with Matteo:**
   - "Cosa esce oggi?" answers with no approval prompt and matches the panel.
   - "Add accounts to a niche" shows an approval prompt; press No. Nothing changes.
   - "Aggiungi una pagina al pannello" is turned down, with a message for Mohitaksh.
   - "Post on the GTA account" is turned down.
   - Restart (`systemctl restart matteo-manager`), then write in the same chat: it answers.
   - A video job runs normally next to it, and `free -g` still shows room.

**Update later:** put the new files in the folder and run `install.sh` again; restart for new settings. Skills go in `skills/<name>/SKILL.md` here.
**Stop:** `systemctl disable --now matteo-manager`. **Take away its access at once:** set another `MANAGER_TOKEN` on the panel.
