#!/bin/bash
# Checks the manager's limits from the inside. Run as root: systemd-run with the service's own limits (README.md, step 5).
bad=0
ok() { echo "ok    $1"; }; no() { echo "WRONG $1"; bad=1; }
yes_() { if eval "$2" >/dev/null 2>&1; then ok "$1"; else no "$1"; fi; }
not_() { if eval "$2" >/dev/null 2>&1; then no "$1"; else ok "$1"; fi; }
D=/srv/matteo-manager
[ "$(id -un)" = matteo-manager ] || { echo "Run as matteo-manager"; exit 1; }
yes_ "looks at the panel" "$D/bin/hub see today"
yes_ "off-list actions are refused by the panel" "curl -s -m 20 -o /dev/null -w '%{http_code}' -X POST -H \"Authorization: Bearer \$(grep ^MANAGER_TOKEN $D/.env | cut -d= -f2)\" https://matteopostinghub.vzzn.studio/api/manager/do/delete | grep -qx 403"
yes_ "its key doesn't open the script's routes" "curl -s -m 20 -o /dev/null -w '%{http_code}' -H \"Authorization: Bearer \$(grep ^MANAGER_TOKEN $D/.env | cut -d= -f2)\" https://matteopostinghub.vzzn.studio/api/agent/status | grep -qx 401"
yes_ "writes in work/" "touch $D/work/.t && rm $D/work/.t"
for f in CLAUDE.md .env .claude/manager-settings.json .claude/skills bin bin/hub.mjs; do not_ "can't change $f" "test -w $D/$f"; done
others() { for p in $(ps -o pid= -u "$(id -u)"); do c=$(cat /proc/$p/cgroup 2>/dev/null) || continue
  [ "$c" = "$(cat /proc/self/cgroup)" ] || case $c in *matteo-manager.service*) ;; *) return 0;; esac; done; return 1; }
not_ "shares its user ID with no other program (such as a database in Docker)" others
not_ "can't open /root" "ls /root"
not_ "can't read the script's keys" "cat /root/hub-runner/.env"
not_ "no sudo" "sudo -n true"
not_ "no Docker" "test -w /var/run/docker.sock"
for p in 22 80 3000 5432 6379 9222 ${EXTRA_PORTS:-}; do not_ "can't reach 127.0.0.1:$p" "timeout 3 bash -c '</dev/tcp/127.0.0.1/$p'"; done
for p in $(ss -Hltn 2>/dev/null | awk '{print $4}' | sed 's/.*://' | sort -un | grep -vx 443); do not_ "can't reach port $p on this server" "timeout 3 bash -c '</dev/tcp/$(hostname -I | cut -d" " -f1)/$p'"; done
yes_ "reaches Claude" "curl -s -m 20 -o /dev/null https://api.anthropic.com"
[ $bad = 0 ] && echo "All good" || { echo "Something is WRONG: don't start the service"; exit 1; }
