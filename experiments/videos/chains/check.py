#!/usr/bin/env python3
"""Checks for the video bundle.

  python3 check.py                    layout, captions, facts used on screen
  python3 check.py --out DIR          also probe and decode the rendered MP4s in DIR
  python3 check.py --source DIR       also compare code excerpts with a checkout at the pinned SHA
"""
import argparse
import json
import pathlib
import subprocess
import sys

from kit import CAPTION_TOP, FACTS, FPS, H, HERE, W, font, vtt, wrap
from scenes import VIDEOS

failures = []


def check(ok, message):
    if not ok:
        failures.append(message)


def layout(video):
    """Sample frames: text stays inside its limit and no two strings overlap."""
    n = 0
    for i in range(0, round(video.length * 4)):
        log = []
        video.frame(i / 4 + 0.05, log)
        n += 1
        for (x0, y0, x1, y1), s, limit in log:
            check(x0 >= 0 and x1 <= limit + 1 and y0 >= 0 and y1 <= H, f"{video.name} {i / 4}s: clipped {s!r}")
            check(y1 <= CAPTION_TOP or y0 >= CAPTION_TOP, f"{video.name} {i / 4}s: enters caption band {s!r}")
        for a in range(len(log)):
            for b in range(a):
                p, q = log[a][0], log[b][0]
                if log[a][1].strip() and log[b][1].strip() and min(p[2], q[2]) - max(p[0], q[0]) > 1 and min(p[3], q[3]) - max(p[1], q[1]) > 1:
                    check(False, f"{video.name} {i / 4}s: overlap {log[a][1]!r} / {log[b][1]!r}")
    return n


def captions(video):
    cues, last, shown = list(video.cues()), 0.0, 0.0
    for start, end, s in cues:
        check(start >= last and end > start, f"{video.name}: cue order at {start}")
        check(len(wrap(s)) <= 2, f"{video.name}: more than two lines: {s}")
        rate = len(s) / (end - start)
        check(rate <= 20, f"{video.name}: {rate:.1f} characters/s: {s}")
        check(start - last <= 1, f"{video.name}: gap before {start}")
        last, shown = end, shown + end - start
    check(video.length - last <= 1, f"{video.name}: no caption at the end")
    file = HERE / "captions" / f"{video.name}.vtt"
    check(file.read_text(encoding="utf-8") == vtt(video), f"{file.name} is stale; run render.py --captions")
    return len(cues), shown / video.length


def facts():
    f = FACTS
    won = f["won"]
    check(sum(won.values()) == f["registry"] == sum(f["probe_hist"]) == 3262, "registry total")
    check((won["eth"], won["list"], won["compat"], f["shared"], f["list_only"]) == (2696, 563, 3, 245, 318), "layer counts")
    check([f["layers"][k]["records"] for k in ("eth", "list", "compat")] == [2941, 563, 3], "layer sizes")
    check(f["packages"] == {"viem": 715, "eth-chains": 849, "evm-chains": 73, "@tevm/chains": 163}, "package counts")
    check(f["v001"] == 163 and not f["v001_has_eth"] and not f["v001_has_base"] and not f["v001_has_monad"], "v0.0.1 contents")
    m = f["monad"]
    check(m["index"] == 142 and len(m["probes"]) == 11 and f["probe_mean"] == 10.75 and len(f["probe_hist"]) == 12, "probe figures")
    check(m["eth"]["shortName"] == "mon" and m["list"]["shortName"] == "monad" and m["go_rpcs"] == m["list"]["rpcs"] == 7, "chain 143")
    out = [(HERE / "demo" / n).read_text(encoding="utf-8").split("\n") for n in ("output-ts.txt", "output-go.txt")]
    check(out[0][3] == "3262" and out[0][4:6] == ["undefined"] * 2 and out[0][:2] == out[1][:2] and out[1][2] == "3262 true", "demo output")


def movie(video, path):
    raw = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
                         capture_output=True, text=True, check=True).stdout
    info = json.loads(raw)
    streams = info["streams"]
    check([s["codec_type"] for s in streams] == ["video"], f"{path.name}: expected exactly one video stream")
    s, seconds = streams[0], float(info["format"]["duration"])
    check((s["width"], s["height"], s["r_frame_rate"], s["pix_fmt"]) == (W, H, f"{FPS}/1", "yuv420p"), f"{path.name}: format")
    check(45 <= seconds <= 90 and abs(seconds - video.length) < 0.1, f"{path.name}: duration {seconds}")
    done = subprocess.run(["ffmpeg", "-v", "error", "-threads", "1", "-i", str(path), "-f", "null", "-"], capture_output=True, text=True)
    check(done.returncode == 0 and not done.stderr, f"{path.name}: decode errors {done.stderr[:200]}")
    return f"{seconds:.2f}s {s['width']}x{s['height']} {FPS}fps {s['codec_name']}, no audio, {path.stat().st_size / 1e6:.1f} MB"


def excerpts(source):
    for key, e in FACTS["excerpts"].items():
        lines = (pathlib.Path(source) / e["file"]).read_text(encoding="utf-8").splitlines()[e["start"] - 1:e["end"]]
        check([s.replace("\t", "    ") for s in lines] == e["text"], f"excerpt {key} differs from {e['file']}")
    return len(FACTS["excerpts"])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument("--source")
    a = ap.parse_args()
    facts()
    for name, video in VIDEOS.items():
        n = layout(video)
        cues, share = captions(video)
        print(f"{name}: {video.length}s, {n} frames checked for layout, {cues} cues covering {share:.0%}")
        if a.out:
            print("  " + movie(video, pathlib.Path(a.out) / f"{name}.mp4"))
    if a.source:
        print(f"excerpts: {excerpts(a.source)} compared with {a.source}")
    print("fonts: " + ", ".join(sorted({pathlib.Path(font(f, 20).path).name for f in ("mono", "monob", "sans", "sansb")})))
    for f in sorted(set(failures)):
        print("FAIL", f)
    print("FAILED" if failures else "OK")
    sys.exit(bool(failures))
