#!/usr/bin/env python3
"""Render the silent captioned videos, their WebVTT files, or single stills.

  python3 render.py                       all three MP4s into ./out
  python3 render.py --video product
  python3 render.py --captions            rewrite captions/*.vtt only
  python3 render.py --video state --still 12.5 --out DIR
"""
import argparse
import pathlib
import subprocess

from kit import FPS, H, HERE, W, vtt
from scenes import VIDEOS


def encode(video, path):
    cmd = ["ffmpeg", "-v", "error", "-y", "-threads", "1",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-an", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "medium",
           "-crf", "18", "-threads", "1", "-x264-params", "threads=1", "-pix_fmt", "yuv420p",
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
           "-metadata", f"title={video.title}", "-movflags", "+faststart", str(path)]
    pipe = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for n in range(round(video.length * FPS)):
        pipe.stdin.write(video.frame(n / FPS).tobytes())
    pipe.stdin.close()
    if pipe.wait():
        raise SystemExit(f"ffmpeg failed for {path}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", choices=[*VIDEOS, "all"], default="all")
    ap.add_argument("--out", default=str(HERE / "out"))
    ap.add_argument("--still", type=float, action="append")
    ap.add_argument("--captions", action="store_true")
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    for name, video in VIDEOS.items():
        if a.video not in ("all", name):
            continue
        if a.captions:
            (HERE / "captions" / f"{name}.vtt").write_text(vtt(video), encoding="utf-8")
            continue
        out.mkdir(parents=True, exist_ok=True)
        if a.still:
            for at in a.still:
                video.frame(at).save(out / f"{name}-{at:05.1f}.png")
            continue
        encode(video, out / f"{name}.mp4")
        print(f"{out / name}.mp4 {video.length:.0f}s")
