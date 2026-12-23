#!/bin/bash
# Puts the system manager's files in place. Run as root from the folder that holds these files. Safe to run again: it
# refreshes the files, keeps work/, and starts nothing.
set -euo pipefail
cd "$(dirname "$0")"
DIR=/srv/matteo-manager RUNNER_ENV=${RUNNER_ENV:-/root/hub-runner/.env}
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
for f in CLAUDE.md hub.mjs settings.json matteo-manager.service; do [ -f "$f" ] || { echo "Missing $f"; exit 1; }; done
NODE=$(command -v node) || { echo "node is missing"; exit 1; }

install -d -m 700 $DIR
install -d -m 755 $DIR/bin $DIR/.claude $DIR/.claude/skills $DIR/work $DIR/work/ads
install -m 644 CLAUDE.md $DIR/CLAUDE.md
install -m 644 hub.mjs $DIR/bin/hub.mjs
install -m 644 settings.json $DIR/.claude/settings.json
printf '#!/bin/sh\nexec node %s/bin/hub.mjs "$@"\n' $DIR > $DIR/bin/hub; chmod 755 $DIR/bin/hub
if [ -d skills ]; then cp -r skills/. $DIR/.claude/skills/; fi
touch $DIR/work/notes.md $DIR/work/requests.md

# The key is worked out from the runner's token the way the panel does it. It is written, never shown.
( umask 077
  KEY=$("$NODE" -e '
    const l = require("fs").readFileSync(process.argv[1], "utf8").split("\n").map((x) => x.match(/^\s*AGENT_TOKEN\s*=\s*(.*?)\s*$/)).find(Boolean);
    const t = l ? l[1].replace(/^["\x27]|["\x27]$/g, "") : "";
    if (t.length < 32) { console.error("No runner token in that file"); process.exit(1); }
    process.stdout.write(require("crypto").createHmac("sha256", t).update("manager").digest("hex"));' "$RUNNER_ENV")
  printf 'MANAGER_TOKEN=%s\nHUB_URL=%s\nTZ=Europe/Rome\n' "$KEY" "${HUB_URL:-https://matteopostinghub.vzzn.studio}" > $DIR/.env )
chmod 600 $DIR/.env

[ -z "${NO_SERVICES:-}" ] || { echo "Files are in place (service skipped)"; exit 0; }
install -m 644 matteo-manager.service /etc/systemd/system/
systemctl daemon-reload
echo "Files are in place. Next: README.md, step 2."
