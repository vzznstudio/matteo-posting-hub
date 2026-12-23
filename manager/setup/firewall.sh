#!/bin/bash
# The manager's user can reach the internet and the public https sites on this server, and nothing else here:
# not the research browser, not Docker's private networks, not Tailscale. Only that user's traffic goes through this chain.
set -eu
U=matteo-manager C=MATTEO-MANAGER
down() { for t in iptables ip6tables; do
  while $t -D OUTPUT -m owner --uid-owner $U -j $C 2>/dev/null; do :; done
  $t -F $C 2>/dev/null || true; $t -X $C 2>/dev/null || true; done; }
down
[ "${1:-up}" = down ] && exit 0
for t in iptables ip6tables; do
  $t -N $C
  $t -A $C -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  if [ $t = iptables ]; then
    for p in udp tcp; do $t -A $C -d 127.0.0.53 -p $p --dport 53 -j RETURN; done
    $t -A $C -d 127.0.0.0/8 -j REJECT
    # This server's own public address, port 443: the panel. Docker may already have rewritten it to a private address.
    $t -A $C -p tcp --dport 443 -m addrtype --dst-type LOCAL -j RETURN
    $t -A $C -p tcp -m conntrack --ctstate DNAT --ctorigdstport 443 -j RETURN
    for n in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16; do $t -A $C -d $n -j REJECT; done
  else
    $t -A $C -d ::1/128 -j REJECT
    $t -A $C -p tcp --dport 443 -m addrtype --dst-type LOCAL -j RETURN
    for n in fc00::/7 fe80::/10; do $t -A $C -d $n -j REJECT; done
  fi
  $t -A $C -m addrtype --dst-type LOCAL -j REJECT
  $t -I OUTPUT 1 -m owner --uid-owner $U -j $C
done
