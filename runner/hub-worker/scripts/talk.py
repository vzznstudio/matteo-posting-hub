#!/usr/bin/env python3
"""What people say under reels: the comments Instagram shows on a public reel page (about a dozen), no login used.

  python3 talk.py <shortcode> [<shortcode> ...]     one reel at a time, 20-60 s apart
  python3 talk.py --selftest

Prints per reel: length, likes, comments, caption, then the comments (likes first, no usernames)."""
import json
import random
import re
import subprocess
import sys
import time


def clean(text):
    return re.sub(r"@[\w.]+", "@…", " ".join(str(text or "").split()))[:200]


def read(code):
    o = subprocess.run(["yt-dlp", "-q", "--skip-download", "--dump-json", f"https://www.instagram.com/reel/{code}/"],
                       capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=90)
    if not o.stdout.strip():
        return print(f"== {code}: not readable ({clean(o.stderr)})", flush=True)
    d = json.loads(o.stdout)
    print(f"== {code}  {d.get('duration') or '?'} s  {d.get('like_count')} likes  {d.get('comment_count')} comments  | {clean(d.get('description'))}", flush=True)
    for c in sorted(d.get("comments") or [], key=lambda c: -(c.get("like_count") or 0)):
        print(f"   {c.get('like_count') or 0:>5}  {clean(c.get('text'))}", flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        assert clean("hi  @some.one_1\nyes") == "hi @… yes"
        print("selftest ok")
    else:
        codes = [c for c in sys.argv[1:] if re.fullmatch(r"[\w-]{5,15}", c)][:20]
        for i, code in enumerate(codes):
            if i:
                time.sleep(random.uniform(20, 60))
            try:
                read(code)
            except Exception as e:  # one unreadable reel never stops the rest
                print(f"== {code}: {e}", flush=True)
