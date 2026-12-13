#!/usr/bin/env python3
"""Burn clean, readable subtitles onto a finished render.

  /root/hub-runner/whisper/bin/python subs.py <video> <script.txt> <out.mp4> [--lang en] [--model small]
  /root/hub-runner/whisper/bin/python subs.py --transcribe <video> [--lang en]   (what a reel says, with times)
  /root/hub-runner/whisper/bin/python subs.py --selftest

script.txt holds only the words spoken, in order (Claude's script; no speaker names, no stage directions).
Timing comes from faster-whisper on the render's own audio; the text comes from the script, so names and
spelling are right. If the render says something else (match under 50%), the subtitles follow what is said.
Exit 3: no speech in the render, post it without subtitles.
"""
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile

FONT_DIR = "/usr/share/fonts/truetype/montserrat"
ACTIVE = "&H003CD7FF&"  # warm yellow (ASS is BGR) on the word being spoken
MAX_WORDS, MAX_CHARS, GAP = 4, 24, 0.6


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
    """Group words into short lines: at most 4 words / 24 chars, break after punctuation or a pause."""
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


def ass(words, w, h):
    size, outline = round(h * 0.043), max(3, round(h * 0.0032))
    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {w}", f"PlayResY: {h}", "WrapStyle: 0", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        # Bottom centre, a third up from the bottom: clear of the Reels / Shorts / TikTok buttons and caption.
        f"Style: Sub,Montserrat ExtraBold,{size},&H00FFFFFF,&H00FFFFFF,&H00101010,&H64000000,0,0,0,0,100,100,0,0,1,{outline},{max(1, outline // 2)},2,{round(w * 0.08)},{round(w * 0.08)},{round(h * 0.30)},1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    groups = chunks(words)
    for gi, g in enumerate(groups):
        nxt_start = groups[gi + 1][0][1] if gi + 1 < len(groups) else g[-1][2] + 0.4
        end = min(g[-1][2] + 0.35, nxt_start)
        for k, (word, start, _) in enumerate(g):
            s = g[0][1] if k == 0 else start
            e = g[k + 1][1] if k + 1 < len(g) else end
            text = " ".join(("{\\c" + ACTIVE + "}" + x[0] + "{\\c&H00FFFFFF&}") if j == k else x[0] for j, x in enumerate(g))
            lines.append(f"Dialogue: 0,{ts(s)},{ts(e)},Sub,,0,0,0,,{{\\fad(60,0)}}{text}" if k == 0 else f"Dialogue: 0,{ts(s)},{ts(e)},Sub,,0,0,0,,{text}")
    return "\n".join(lines) + "\n"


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
        heard = [(x.word.strip(), x.start, x.end) for s in segs for x in (s.words or []) if x.word.strip()]
    return heard, info.language


def run(video, script_path, out, lang=None, model="small"):
    script_words = open(script_path, encoding="utf-8-sig").read().split()
    probe = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", video]))
    w, h = probe["streams"][0]["width"], probe["streams"][0]["height"]
    heard, language = hear(video, lang, model)
    if not heard:
        print(json.dumps({"subtitles": False, "reason": "no speech in the render"}))
        sys.exit(3)
    words, ratio = align(script_words, heard) if script_words else (heard, 0.0)
    source = "script"
    if ratio < 0.5:  # the render says something else: subtitle what is said
        words, source = heard, "heard"
    ass_path = os.path.splitext(out)[0] + ".ass"
    open(ass_path, "w", encoding="utf-8").write(ass(words, w, h))
    flt = "ass=" + ass_path.replace("\\", "/").replace(":", "\\:") + ":fontsdir=" + FONT_DIR
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-vf", flt, "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", out], check=True)
    print(json.dumps({"subtitles": True, "out": out, "ass": ass_path, "language": language, "match": round(ratio, 2), "text": source, "heard": " ".join(x[0] for x in heard)}))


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
    assert "Montserrat ExtraBold" in ass(words, 1080, 1920)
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
        run(a[0], a[1], a[2], opt.get("--lang"), opt.get("--model", "small"))
    else:
        print(__doc__)
        sys.exit(2)
