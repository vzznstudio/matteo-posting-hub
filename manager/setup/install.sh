#!/bin/bash
# Sets up the system manager on the server. Run as root from the folder that holds these files. Safe to run again: it
# refreshes the files, keeps work/ and the sign-in, and starts nothing. It only touches its own user, folder and two services.
set -euo pipefail
cd "$(dirname "$0")"
U=matteo-manager DIR=/srv/matteo-manager HOME_DIR=/var/lib/matteo-manager RUNNER_ENV=${RUNNER_ENV:-/root/hub-runner/.env}
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
for f in CLAUDE.md hub.mjs settings.json firewall.sh check.sh matteo-manager.service matteo-manager-firewall.service; do [ -f "$f" ] || { echo "Missing $f"; exit 1; }; done
NODE=$(command -v node) || { echo "node is missing"; exit 1; }
case $(readlink -f "$NODE") in /root/*|/home/*) echo "node is only in a private folder ($NODE): install it for everyone first"; exit 1;; esac
case $(stat -c %A /root) in *------) ;; *) echo "WARNING: /root can be opened by other users. The service hides it, but close it too: chmod 700 /root";; esac

# A fixed, unused ID. The one Linux picks (999) is also the databases' ID inside Docker, and to the server equal IDs are the same user.
ID=47110
if [ "$(id -u $U 2>/dev/null)" != $ID ] || [ "$(id -g $U)" != $ID ]; then
  if getent passwd $ID || getent group $ID || ps -eo uid=,gid= | grep -qw $ID; then echo "ID $ID is already used: pick another one in install.sh"; exit 1; fi
  if id $U >/dev/null 2>&1; then
    if [ -z "${NO_SERVICES:-}" ] && systemctl is-active --quiet matteo-manager; then echo "Stop matteo-manager first: its ID has to change"; exit 1; fi
    OLD_UID=$(id -u $U) OLD_GID=$(id -g $U)
    # The firewall rules hold the old number, so they go before it changes and come back below.
    if [ -x $DIR/bin/firewall.sh ]; then $DIR/bin/firewall.sh down; fi
    groupmod -g $ID $U
    usermod -u $ID -g $ID $U
    for d in $DIR $HOME_DIR; do [ -d $d ] || continue
      find $d -xdev -uid "$OLD_UID" -exec chown -h $ID {} +
      find $d -xdev -gid "$OLD_GID" -exec chgrp -h $ID {} +
    done
  else
    groupadd --system -g $ID $U
    useradd --system -u $ID -g $ID --home-dir $HOME_DIR --create-home --shell /bin/bash $U
  fi
fi
chmod 700 $HOME_DIR
[ "$(id -nG $U)" = $U ] || { echo "$U is in other groups: $(id -nG $U)"; exit 1; }

# Root owns everything; the manager reads it and writes only in work/.
install -d -o root -g $U -m 750 $DIR $DIR/bin $DIR/.claude $DIR/.claude/skills
install -d -o $U -g $U -m 750 $DIR/work $DIR/work/ads
install -o root -g $U -m 640 CLAUDE.md $DIR/CLAUDE.md
install -o root -g $U -m 640 hub.mjs $DIR/bin/hub.mjs
install -o root -g $U -m 640 settings.json $DIR/.claude/manager-settings.json
install -o root -g root -m 750 firewall.sh $DIR/bin/firewall.sh
install -o root -g root -m 755 check.sh $DIR/bin/check.sh
printf '#!/bin/sh\nexec node %s/bin/hub.mjs "$@"\n' $DIR > $DIR/bin/hub; chown root:$U $DIR/bin/hub; chmod 750 $DIR/bin/hub
if [ -d skills ]; then cp -r skills/. $DIR/.claude/skills/; chown -R root:$U $DIR/.claude/skills; chmod -R u=rwX,g=rX,o= $DIR/.claude/skills; fi
for f in notes.md requests.md; do [ -e $DIR/work/$f ] || install -o $U -g $U -m 640 /dev/null $DIR/work/$f; done

# The key is worked out from the runner's token the way the panel does it. It is written, never shown.
( umask 077
  KEY=$("$NODE" -e '
    const l = require("fs").readFileSync(process.argv[1], "utf8").split("\n").map((x) => x.match(/^\s*AGENT_TOKEN\s*=\s*(.*?)\s*$/)).find(Boolean);
    const t = l ? l[1].replace(/^["\x27]|["\x27]$/g, "") : "";
    if (t.length < 32) { console.error("No runner token in that file"); process.exit(1); }
    process.stdout.write(require("crypto").createHmac("sha256", t).update("manager").digest("hex"));' "$RUNNER_ENV")
  printf 'MANAGER_TOKEN=%s\nHUB_URL=%s\nTZ=Europe/Rome\n' "$KEY" "${HUB_URL:-https://matteopostinghub.vzzn.studio}" > $DIR/.env )
chown root:$U $DIR/.env; chmod 640 $DIR/.env

[ -z "${NO_SERVICES:-}" ] || { echo "Files are in place (services skipped)"; exit 0; }
install -m 644 matteo-manager.service matteo-manager-firewall.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now matteo-manager-firewall.service
$DIR/bin/firewall.sh up # also when the service was already on: the rules may be new
echo "Files are in place. Next: README.md, step 3 (install Claude for this user and sign in)."
