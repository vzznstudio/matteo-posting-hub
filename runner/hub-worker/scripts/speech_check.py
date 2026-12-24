"""Check who says each line of a render, because nobody listens to it here: the voice's pitch per line, and a sheet of frames to see whose mouth moves.

  python speech_check.py render.mp4 lines.json --out speech
  python speech_check.py --selftest

lines.json: [{"start": 13.1, "end": 13.7, "speaker": "ETHAN", "voice": "low", "text": "Guy friend?"}, ...], times as heard in the RENDER
(subs.py --transcribe render.mp4). voice: "low" (a man), "high" (a woman or a child).
Prints one JSON row per line: the pitch in Hz and "ok", "WRONG VOICE?" or "unclear" (music, whispering, too short, or between a man's and a
woman's range). Writes <out>/speech.json (the rows) and <out>/line_01.jpg...: 10 frames a second over the line, in reading order. A hint, not proof: look at every sheet too.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np

SR = 16000
LOW_MAX, HIGH_MIN = 155, 175  # Hz; in between is unclear


def pitch(x):
    """Median pitch of the voiced frames (autocorrelation, 70-400 Hz), and how many there were."""
    n, hop, out = 800, 160, []
    if len(x) < n:
        return None, 0
    loud = np.sqrt(np.mean(x**2)) * 0.6
    for i in range(0, len(x) - n, hop):
        f = x[i:i + n]
        if np.sqrt(np.mean(f**2)) < loud or not f.any():
            continue
        f = (f - f.mean()) * np.hanning(n)
        ac = np.fft.irfft(np.abs(np.fft.rfft(f, 2 * n)) ** 2)[:n]
        win = np.fft.irfft(np.abs(np.fft.rfft(np.hanning(n), 2 * n)) ** 2)[:n]
        r = (ac / ac[0]) / (win / win[0]).clip(1e-3)
        lo, hi = SR // 400, SR // 70
        best = r[lo:hi].max()
        if best < 0.6:
            continue
        # the shortest lag that is nearly as good: avoids reading a high voice one octave too low
        k = next((j for j in range(lo + 1, hi) if r[j] >= 0.9 * best and r[j] >= r[j - 1] and r[j] >= r[j + 1]), None)
        if k:  # no peak inside the range: not a voice we can measure
            out.append(SR / k)
    return (float(np.median(out)) if out else None), len(out)


def verdict(hz, frames, voice):
    if hz is None or frames < 8 or voice not in ("low", "high") or LOW_MAX < hz < HIGH_MIN:
        return "unclear"
    return "ok" if (hz <= LOW_MAX) == (voice == "low") else "WRONG VOICE?"


def main(video, lines, out):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", video, "-vn", "-ac", "1", "-ar", str(SR), "-af", "highpass=f=70,lowpass=f=1000", "-f", "f32le", "-"])
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    Path(out).mkdir(parents=True, exist_ok=True)
    rows = []
    for i, l in enumerate(json.loads(Path(lines).read_text()), 1):
        a, b = float(l["start"]), float(l["end"])
        hz, n = pitch(x[int(a * SR):int(b * SR)])
        sheet = f"{out}/line_{i:02d}.jpg"
        count = max(1, min(40, round((b - a) * 10)))
        cols = min(count, 8)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(a), "-t", str(max(b - a, 0.1)), "-i", video, "-vf", f"fps=10,scale=360:-2,tile={cols}x{-(-count // cols)}", "-frames:v", "1", sheet], check=True)
        rows.append({"line": i, "speaker": l["speaker"], "text": l.get("text", ""), "start": a, "end": b, "hz": hz and round(hz), "voice": verdict(hz, n, l.get("voice")), "sheet": sheet})
        print(json.dumps(rows[-1], ensure_ascii=False))
    Path(out, "speech.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))


def selftest():
    t = np.arange(SR) / SR
    for hz in (100, 120, 210, 260):
        x = sum(np.sin(2 * np.pi * hz * k * t) / k for k in range(1, 5))
        got, n = pitch(x)
        assert abs(got - hz) < 5, (hz, got)
        assert verdict(got, n, "low" if hz < 160 else "high") == "ok" and verdict(got, n, "high" if hz < 160 else "low") == "WRONG VOICE?"
    slide = np.sin(2 * np.pi * np.cumsum(np.linspace(30, 75, SR)) / SR)  # below the range: no peak, no crash
    pitch(slide)
    assert pitch(np.zeros(SR))[0] is None and verdict(None, 0, "low") == "unclear"
    print("ok")


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
    else:
        main(sys.argv[1], sys.argv[2], sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else "speech")
