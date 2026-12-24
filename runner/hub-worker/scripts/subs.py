#!/usr/bin/env python3
"""Burn clean, readable subtitles onto a finished render.

  /root/hub-runner/whisper/bin/python subs.py <video> <script.txt|-> <out.mp4> [--lang en] [--model small] [--font "ZT Nature"] [--overlays overlays.json]
  /root/hub-runner/whisper/bin/python subs.py --transcribe <video> [--lang en]   (what a reel says, with times)
  /root/hub-runner/whisper/bin/python subs.py --selftest

script.txt holds only the words spoken, in order (Claude's script; no speaker names, no stage directions).
Timing comes from faster-whisper on the render's own audio; the text comes from the script, so names and
spelling are right. If the render says something else (match under 50%), the subtitles follow what is said.
Script "-": no subtitles (nobody speaks), only the overlays.
overlays.json: our rewrite of the source's on-screen text, burned in plain white with ZT Nature:
  [{"text": "Pull to your upper chest", "start": 1.2, "end": 3.4, "at": "top"|"center"|"lower", "kind": "title"|"text"}]
plus, for workout videos, pictures and form lines (x, y, w as a share of the frame width/height, centre point):
  {"kind": "image", "file": "glutes.png", "start": 0.5, "end": 6, "x": 0.5, "y": 0.16, "w": 0.55}   a transparent PNG (muscle map)
  {"kind": "dots", "points": [[0.42, 0.55], [0.47, 0.68], [0.45, 0.82]], "start": 2, "end": 5, "color": "#35E0D0"}   dotted guide line
  {"kind": "line", "points": [[0.36, 0.185], [0.64, 0.185]], "start": 3, "end": 5, "color": "#8B5CF6", "thick": 0.003}   solid accent line
Text placed like the source's (any text event with x and y): {"text", "start", "end", "x", "y" (its centre, shares of the
frame), "size" (font height / frame height), "font" (a ZT Nature weight), "color", "spacing" (letter spacing px), "caps", "stroke" (px, 0-5),
"strokeColor", "shadow", "an" (5 = centred on x,y; 4 = left edge at x)}.
Subtitle look: --sub-size 0.03 (share of height) --sub-bottom 0.70 (where the line's bottom sits) --stroke 0 (px, max 5) --bold 1.
Exit 3: nothing to burn (no speech and no overlays): post the render as it is.
"""
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile

FONT_DIR = "/usr/share/fonts/truetype/zt"
FONT = "ZT Nature"  # ZT Nature Medium for subtitles
TITLE_FONT = "ZT Nature"  # titles too, in bold
MAX_WORDS, MAX_CHARS, GAP = 5, 30, 0.6


def house(font):
    """The only font on our videos is ZT Nature: any other name becomes its bold weight.
    A weight becomes the font file's own name (ZTNature-Bold): libass doesn't find "ZT Nature Bold" and draws DejaVu Sans."""
    if font == "ZT Nature":
        return font
    m = re.fullmatch(r"ZT ?Nature[ -](Medium|SemiBold|Bold|ExtraBold|Black)", str(font))
    return f"ZTNature-{m[1] if m else 'Bold'}"


def norm(w):
    return re.sub(r"[^\w]", "", w.lower())


def align(script_words, heard):
    """heard: [(word, start, end)]. Returns [(script word, start, end)] with timings from heard."""
    a = [norm(w) for w in script_words]
    b = [norm(w) for w, _, _ in heard]
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    out = [None] * len(script_words)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                out[i1 + k] = (script_words[i1 + k], heard[j1 + k][1], heard[j1 + k][2])
        elif tag == "replace":  # spread the heard span over the script words
            s, e = heard[j1][1], heard[j2 - 1][2]
            step = (e - s) / (i2 - i1)
            for k in range(i2 - i1):
                out[i1 + k] = (script_words[i1 + k], s + k * step, s + (k + 1) * step)
    # Script words the model never said: squeeze between neighbours so nothing is lost or out of order.
    for i, v in enumerate(out):
        if v is None:
            prev = next((out[j][2] for j in range(i - 1, -1, -1) if out[j]), 0.0)
            nxt = next((out[j][1] for j in range(i + 1, len(out)) if out[j]), prev + 0.3)
            out[i] = (script_words[i], prev, max(prev + 0.05, min(nxt, prev + 0.3)))
    return out, sm.ratio()


def chunks(words):
    """Group words into short lines: at most 5 words / 30 chars, break after punctuation or a pause."""
    out, cur = [], []
    for i, w in enumerate(words):
        cur.append(w)
        text = " ".join(x[0] for x in cur)
        nxt = words[i + 1] if i + 1 < len(words) else None
        if (nxt is None or len(cur) >= MAX_WORDS or len(text) >= MAX_CHARS or re.search(r"[.,!?;:…]$", w[0])
                or (nxt[1] - w[2]) > GAP):
            out.append(cur)
            cur = []
    return out


def ts(t):
    t = max(0.0, t)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


# Overlay positions as a share of the height: top clear of the app's top bar, lower above the subtitles.
AT = {"top": ("8", 0.13), "center": ("5", 0.5), "lower": ("2", 0.62)}


def rgb(hexcol):
    """'#35E0D0' -> ASS '&HD0E035&' (blue, green, red)."""
    c = hexcol.lstrip("#")
    return f"&H{c[4:6]}{c[2:4]}{c[0:2]}&".upper()


def dots(points, w, h, dash=None, gap=None, thick=None):
    """ASS drawing for a dotted guide line through points (shares of the frame), with a round dot at each joint."""
    dash, gap, thick = dash or w * 0.018, gap or w * 0.012, thick or max(4, round(w * 0.006))
    pts = [(x * w, y * h) for x, y in points]
    shapes = []
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        L = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5 or 1
        ux, uy = (x2 - x1) / L, (y2 - y1) / L
        nx, ny = -uy * thick / 2, ux * thick / 2
        t = 0.0
        while t < L:
            a, b = t, min(t + dash, L)
            ax, ay, bx, by = x1 + ux * a, y1 + uy * a, x1 + ux * b, y1 + uy * b
            shapes.append(f"m {ax + nx:.0f} {ay + ny:.0f} l {bx + nx:.0f} {by + ny:.0f} {bx - nx:.0f} {by - ny:.0f} {ax - nx:.0f} {ay - ny:.0f}")
            t += dash + gap
    r = thick * 1.6
    for x, y in pts:  # joints: a round dot (four bezier quarters)
        k = r * 0.5523
        shapes.append(f"m {x:.0f} {y - r:.0f} b {x + k:.0f} {y - r:.0f} {x + r:.0f} {y - k:.0f} {x + r:.0f} {y:.0f} b {x + r:.0f} {y + k:.0f} {x + k:.0f} {y + r:.0f} {x:.0f} {y + r:.0f} "
                      f"b {x - k:.0f} {y + r:.0f} {x - r:.0f} {y + k:.0f} {x - r:.0f} {y:.0f} b {x - r:.0f} {y - k:.0f} {x - k:.0f} {y - r:.0f} {x:.0f} {y - r:.0f}")
    return " ".join(shapes)


def esc(t):
    return t.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", "\\N")


def ass(words, w, h, font=FONT, overlays=(), sub_size=0.03, sub_bottom=0.70, stroke=0, bold=False):
    font = house(font)
    bold = bold and font == "ZT Nature"  # a named weight is already that heavy
    size = round(h * sub_size)
    stroke = max(0, min(5, float(stroke)))  # a light border at most
    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {w}", f"PlayResY: {h}", "WrapStyle: 0", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        # Bottom centre, a third up from the bottom: clear of the Reels / Shorts / TikTok buttons and caption.
        f"Style: Sub,{font},{size},&H00FFFFFF,&H00FFFFFF,&H00101010,&H64000000,{-1 if bold else 0},0,0,0,100,100,0,0,1,{stroke:g},{1 if stroke else 0},2,{round(w * 0.08)},{round(w * 0.08)},{round(h * (1 - sub_bottom))},1",
        # On-screen text: bold sans titles, ZT Nature text; plain white like the subtitles.
        f"Style: Title,{TITLE_FONT},{round(h * 0.046)},&H00FFFFFF,&H00FFFFFF,&H00101010,&H64000000,-1,0,0,0,100,100,0,0,1,0,0,8,{round(w * 0.08)},{round(w * 0.08)},0,1",
        f"Style: Text,ZT Nature,{round(h * 0.034)},&H00FFFFFF,&H00FFFFFF,&H00101010,&H64000000,0,0,0,0,100,100,0,0,1,0,0,8,{round(w * 0.08)},{round(w * 0.08)},0,1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    groups = chunks(words)
    for gi, g in enumerate(groups):
        nxt_start = groups[gi + 1][0][1] if gi + 1 < len(groups) else g[-1][2] + 0.4
        end = min(g[-1][2] + 0.35, nxt_start)
        lines.append(f"Dialogue: 0,{ts(g[0][1])},{ts(end)},Sub,,0,0,0,,{{\\fad(80,80)}}" + " ".join(x[0] for x in g))
    for o in overlays:
        if o.get("kind") == "image":
            continue  # composited by ffmpeg before the subtitles
        if o.get("kind") == "dots":
            lines.append(f"Dialogue: 1,{ts(float(o['start']))},{ts(float(o['end']))},Text,,0,0,0,,{{\\an7\\pos(0,0)\\bord0\\shad0\\1c{rgb(o.get('color', '#35E0D0'))}\\fad(150,150)\\p1}}{dots(o['points'], w, h)}{{\\p0}}")
            continue
        if o.get("kind") == "line":
            (x1, y1), (x2, y2) = o["points"][0], o["points"][-1]
            t = float(o.get("thick", 0.003)) * h
            lines.append(f"Dialogue: 1,{ts(float(o['start']))},{ts(float(o['end']))},Text,,0,0,0,,{{\\an7\\pos(0,0)\\bord0\\shad0\\1c{rgb(o.get('color', '#FFFFFF'))}\\fad(150,150)\\p1}}m {x1*w:.0f} {y1*h - t/2:.0f} l {x2*w:.0f} {y2*h - t/2:.0f} {x2*w:.0f} {y2*h + t/2:.0f} {x1*w:.0f} {y1*h + t/2:.0f}{{\\p0}}")
            continue
        if "x" in o and "y" in o:  # placed like the source: own position, size, font, colour, border
            text = str(o["text"]).upper() if o.get("caps") else str(o["text"])
            tags = f"\\an{int(o.get('an', 5))}\\pos({float(o['x'])*w:.0f},{float(o['y'])*h:.0f})\\fs{float(o.get('size', 0.034))*h:.0f}\\fsp{float(o.get('spacing', 0)):g}"
            tags += f"\\fn{house(o.get('font') or ('ZT Nature Bold' if o.get('kind') == 'title' else 'ZT Nature'))}\\1c{rgb(o.get('color', '#FFFFFF'))}"
            tags += f"\\bord{max(0, min(5, float(o.get('stroke', 0)))):g}\\3c{rgb(o.get('strokeColor', '#111111'))}\\shad{float(o.get('shadow', 0)):g}\\fad(150,150)"
            lines.append(f"Dialogue: 1,{ts(float(o['start']))},{ts(float(o['end']))},Text,,0,0,0,,{{{tags}}}{esc(text)}")
            continue
        an, y = AT.get(o.get("at", "top"), AT["top"])
        style = "Title" if o.get("kind") == "title" else "Text"
        lines.append(f"Dialogue: 1,{ts(float(o['start']))},{ts(float(o['end']))},{style},,0,0,0,,{{\\an{an}\\pos({w // 2},{round(h * y)})\\fad(150,150)}}{esc(str(o['text']))}")
    return "\n".join(lines) + "\n"


def onset(audio, start, end, sr=16000):
    """Where a word's sound really begins. Whisper likes to start a word right after the one before, across a pause, and the
    subtitle then sits over the wrong face."""
    import numpy as np
    x, n = audio[int(start * sr):int(end * sr)], sr // 50  # 20 ms steps
    if end - start < 0.6 or len(x) < n * 20:
        return start
    rms = np.sqrt((x[:len(x) // n * n].reshape(-1, n).astype(np.float64) ** 2).mean(1))
    rms = np.convolve(rms, np.ones(3) / 3, "same")
    low, high = np.percentile(rms, 10), rms.max()
    if high < 2 * low + 1e-6:  # no clear pause: loud music, or one long word
        return start
    at = float(np.argmax(rms > low + 0.35 * (high - low))) * 0.02
    return round(start + at - 0.05, 2) if at > 0.35 else start


def hear(video, lang=None, model="small"):
    """Spoken words of a video with their times, and the detected language."""
    from faster_whisper import WhisperModel
    with tempfile.TemporaryDirectory() as tmp:
        import numpy as np
        raw = os.path.join(tmp, "a.f32")
        # Raw 16 kHz mono samples straight to whisper: its own decoder (PyAV) breaks across versions.
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-ac", "1", "-ar", "16000", "-f", "f32le", raw], check=True)
        audio = np.fromfile(raw, dtype=np.float32)
        segs, info = WhisperModel(model, device="cpu", compute_type="int8").transcribe(audio, language=lang, word_timestamps=True, vad_filter=True)
        heard = [(x.word.strip(), onset(audio, x.start, x.end), x.end) for s in segs for x in (s.words or []) if x.word.strip()]
    return heard, info.language


def run(video, script_path, out, lang=None, model="small", font=FONT, overlays_path=None, sub_size=0.03, sub_bottom=0.70, stroke=0, bold=False):
    overlays = json.load(open(overlays_path, encoding="utf-8-sig")) if overlays_path else []
    probe = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", video]))
    w, h = probe["streams"][0]["width"], probe["streams"][0]["height"]
    words, ratio, source, heard, language = [], 0.0, "none", [], None
    if script_path != "-":
        script_words = open(script_path, encoding="utf-8-sig").read().split()
        heard, language = hear(video, lang, model)
        if heard:
            words, ratio = align(script_words, heard) if script_words else (heard, 0.0)
            source = "script"
            if ratio < 0.5:  # the render says something else: subtitle what is said
                words, source = heard, "heard"
    if not words and not overlays:
        print(json.dumps({"subtitles": False, "overlays": 0, "reason": "no speech in the render and no overlays"}))
        sys.exit(3)
    ass_path = os.path.splitext(out)[0] + ".ass"
    open(ass_path, "w", encoding="utf-8").write(ass(words, w, h, font, overlays, sub_size, sub_bottom, stroke, bold))
    flt = "ass=" + ass_path.replace("\\", "/").replace(":", "\\:") + ":fontsdir=" + FONT_DIR
    # Pictures (muscle maps) first, faded in and out at their times, then the text and lines on top.
    imgs = [o for o in overlays if o.get("kind") == "image"]
    inputs, graph, last = ["-i", video], [], "0:v"
    base = os.path.dirname(os.path.abspath(overlays_path)) if overlays_path else "."
    for i, o in enumerate(imgs, 1):
        f = o["file"] if os.path.isabs(o["file"]) else os.path.join(base, o["file"])
        s0, s1 = float(o["start"]), float(o["end"])
        pw = round(w * float(o.get("w", 0.5)) / 2) * 2
        inputs += ["-loop", "1", "-t", f"{s1 + 0.5:.2f}", "-i", f]
        graph.append(f"[{i}:v]scale={pw}:-1,format=rgba,fade=t=in:st={s0:.2f}:d=0.2:alpha=1,fade=t=out:st={max(s0, s1 - 0.2):.2f}:d=0.2:alpha=1[p{i}]")
        graph.append(f"[{last}][p{i}]overlay=x={round(w * float(o.get('x', 0.5)))}-w/2:y={round(h * float(o.get('y', 0.2)))}-h/2:enable='between(t,{s0:.2f},{s1:.2f})':eof_action=pass[v{i}]")
        last = f"v{i}"
    graph.append(f"[{last}]{flt}[out]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(graph), "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", out], check=True)
    print(json.dumps({"subtitles": bool(words), "overlays": len(overlays), "out": out, "ass": ass_path, "language": language, "match": round(ratio, 2), "text": source, "heard": " ".join(x[0] for x in heard)}))


def selftest():
    heard = [("hi", 0.0, 0.3), ("nona", 0.35, 0.7), ("where", 1.6, 1.8), ("is", 1.8, 1.9), ("it", 1.9, 2.1)]
    words, ratio = align(["Hi,", "Nonna!", "Where", "is", "it?"], heard)
    assert [w[0] for w in words] == ["Hi,", "Nonna!", "Where", "is", "it?"], words
    assert words[1][1] == 0.35 and words[4][2] == 2.1, words
    assert ratio > 0.5
    g = chunks(words)
    assert [len(x) for x in g] == [1, 1, 3], g  # breaks after "Hi," and "Nonna!"
    words, _ = align(["one", "two", "three"], [("one", 0, 0.2), ("three", 0.6, 0.8)])
    assert words[1][1] >= 0.2 and words[1][2] <= 0.6, words  # missed word kept, in order
    out = ass(words, 1080, 1920)
    assert "Style: Sub,ZT Nature,58," in out and out.count("Dialogue:") == 1 and "\\c&" not in out, out
    out = ass([], 1080, 1920, overlays=[{"text": "Lat pull-down {form}", "start": 1, "end": 3, "at": "top", "kind": "title"}, {"text": "Chest up", "start": 2, "end": 4, "at": "lower"}])
    assert "Title,,0,0,0,,{\\an8\\pos(540,250)\\fad(150,150)}Lat pull-down (form)" in out, out
    assert "Text,,0,0,0,,{\\an2\\pos(540,1190)" in out and "Style: Title,ZT Nature,88," in out, out
    out = ass([], 1080, 1920, overlays=[{"kind": "dots", "points": [[0.4, 0.5], [0.5, 0.6]], "start": 1, "end": 2, "color": "#35E0D0"}, {"kind": "image", "file": "x.png", "start": 0, "end": 1}])
    assert "\\1c&HD0E035&" in out and "\\p1}m " in out and out.count("Dialogue:") == 1, out
    out = ass([("hi", 0, 0.3)], 1080, 1920, overlays=[{"text": "3x10", "start": 1, "end": 2, "x": 0.5, "y": 0.21, "size": 0.03, "font": "Franie Black", "color": "#A78BFA", "stroke": 9},
                                                    {"kind": "line", "points": [[0.36, 0.185], [0.64, 0.185]], "start": 1, "end": 2}], stroke=2)
    assert "\\pos(540,403)\\fs58" in out and "\\fnZTNature-Bold\\" in out and "Franie" not in out and "\\bord5" in out and ",2,1,2," in out, out
    assert [house(f) for f in ("ZT Nature", "ZT Nature Black", "ZTNature-Medium", "ZT Formom")] == ["ZT Nature", "ZTNature-Black", "ZTNature-Medium", "ZTNature-Bold"]
    assert "Style: Sub,ZTNature-Black,58,&H00FFFFFF,&H00FFFFFF,&H00101010,&H64000000,0," in ass([], 1080, 1920, "ZT Nature Black", bold=True)
    import numpy as np
    sr = 16000
    late = np.random.default_rng(1).normal(0, 0.01, sr * 2)  # quiet room, the word at 1.4 s
    late[int(1.4 * sr):int(1.8 * sr)] += 0.3 * np.sin(np.arange(int(1.8 * sr) - int(1.4 * sr)) / 12)
    assert abs(onset(late, 0.0, 1.9) - 1.35) < 0.06, onset(late, 0.0, 1.9)
    assert onset(late, 1.4, 1.8) == 1.4 and onset(np.full(sr * 2, 0.1), 0, 1.5) == 0
    print("selftest ok")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["--selftest"]:
        selftest()
    elif a[:1] == ["--transcribe"] and len(a) >= 2:
        opt = dict(zip(a[2::2], a[3::2]))
        heard, language = hear(a[1], opt.get("--lang"), opt.get("--model", "small"))
        print(json.dumps({"language": language, "text": " ".join(x[0] for x in heard), "words": [[x[0], round(x[1], 2), round(x[2], 2)] for x in heard]}, ensure_ascii=False))
    elif len(a) >= 3:
        opt = dict(zip(a[3::2], a[4::2]))
        run(a[0], a[1], a[2], opt.get("--lang"), opt.get("--model", "small"), opt.get("--font", FONT), opt.get("--overlays"),
            float(opt.get("--sub-size", 0.03)), float(opt.get("--sub-bottom", 0.70)), float(opt.get("--stroke", 0)), opt.get("--bold", "0") == "1")
    else:
        print(__doc__)
        sys.exit(2)
