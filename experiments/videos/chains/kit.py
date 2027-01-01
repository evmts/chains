"""Drawing helpers shared by the three videos: type, colour, code panels, captions."""
import functools
import json
import pathlib
import re

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
FACTS = json.loads((HERE / "data/facts.json").read_text(encoding="utf-8"))

W, H, FPS = 1280, 720, 24
LEFT, RIGHT = 64, 1216
CAPTION_TOP = 622
FADE = 0.35  # scene fade in and out, seconds

PAPER = (238, 242, 240)
PANEL = (255, 255, 255)
RULE = (196, 205, 201)
INK = (19, 31, 28)
MUTED = (82, 98, 92)
FAINT = (214, 221, 218)
# One colour per data layer, used the same way in all three videos.
ETH = (37, 84, 199)
LIST = (194, 65, 12)
COMPAT = (124, 58, 237)
GOOD = (15, 118, 78)

FONTS = {
    "mono": ["jetbrains-mono/JetBrainsMono-Regular.ttf", "dejavu/DejaVuSansMono.ttf"],
    "monob": ["jetbrains-mono/JetBrainsMono-Bold.ttf", "dejavu/DejaVuSansMono-Bold.ttf"],
    "sans": ["liberation/LiberationSans-Regular.ttf", "dejavu/DejaVuSans.ttf"],
    "sansb": ["liberation/LiberationSans-Bold.ttf", "dejavu/DejaVuSans-Bold.ttf"],
}


def font_path(face):
    for name in FONTS[face]:
        path = pathlib.Path("/usr/share/fonts/truetype") / name
        if path.exists():
            return str(path)
    raise SystemExit(f"no font found for {face}: tried {FONTS[face]}")


@functools.lru_cache(None)
def font(face, size):
    # Basic layout: no ligatures, so code shows the characters that are in the file.
    return ImageFont.truetype(font_path(face), size, layout_engine=ImageFont.Layout.BASIC)


def ramp(t, start, length=0.45):
    """0 to 1 with a soft stop, beginning at `start`."""
    x = min(1.0, max(0.0, (t - start) / length))
    return 1 - (1 - x) ** 3


def mix(a, b, k):
    return tuple(round(x + (y - x) * k) for x, y in zip(a, b))


class Canvas:
    """One frame. `log` collects every visible text box for check.py."""

    def __init__(self, log=None):
        self.im = Image.new("RGB", (W, H), PAPER)
        self.d = ImageDraw.Draw(self.im)
        self.log = log

    def text(self, x, y, s, size=22, face="sans", col=INK, a=1.0, anchor="la", on=PAPER, limit=RIGHT):
        """Anchored text; `on` is the colour behind it, used for fades."""
        if a <= 0.01 or not s:
            return x
        f = font(face, size)
        box = self.d.textbbox((x, y), s, font=f, anchor=anchor)
        if self.log is not None and a > 0.5:
            self.log.append((box, s, limit))
        self.d.text((x, y), s, font=f, fill=mix(on, col, a), anchor=anchor)
        return x + f.getlength(s)

    def rect(self, x0, y0, x1, y1, fill=None, line=None, a=1.0, on=PAPER, width=2):
        if a <= 0.01 or x1 <= x0 or y1 <= y0:
            return
        self.d.rectangle((round(x0), round(y0), round(x1), round(y1)),
                         fill=fill and mix(on, fill, a), outline=line and mix(on, line, a), width=width)

    def title(self, s, t, sub=None):
        self.text(LEFT, 40, s, 38, "monob", a=ramp(t, 0.1))
        if sub:
            self.text(LEFT, 94, sub, 22, "sans", MUTED, ramp(t, 0.3))

    def source(self, s, t):
        self.text(LEFT, 588, "Source: " + s, 17, "sans", MUTED, ramp(t, 0.6))

    def arrow(self, points, k=1.0, col=INK, width=3):
        """Axis-aligned poly-line drawn progressively, with a head when complete."""
        if k <= 0:
            return
        lengths = [abs(b[0] - a[0]) + abs(b[1] - a[1]) for a, b in zip(points, points[1:])]
        left = sum(lengths) * k
        for (a, b), n in zip(zip(points, points[1:]), lengths):
            if left <= 0:
                return
            f = min(1, left / n) if n else 1
            end = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
            self.d.line((a, end), fill=col, width=width)
            left -= n
        if k >= 1:
            (x0, y0), (x, y) = points[-2:]
            s = 9
            if x0 == x:
                u = s if y > y0 else -s
                head = [(x - s * 0.7, y - u), (x + s * 0.7, y - u), (x, y + u * 0.35)]
            else:
                u = s if x > x0 else -s
                head = [(x - u, y - s * 0.7), (x - u, y + s * 0.7), (x + u * 0.35, y)]
            self.d.polygon(head, fill=col)

    def panel(self, x0, y0, x1, y1, label, a=1.0, bar=INK):
        self.rect(x0, y0, x1, y1, PANEL, RULE, a)
        self.rect(x0, y0, x0 + 5, y1, bar, a=a)
        if label:
            self.text(x0 + 24, y0 + 13, label, 17, "mono", MUTED, a, on=PANEL, limit=x1 - 12)

    def code(self, x, y, lines, a=1.0, size=20, step=30, first=None, hot=(), limit=RIGHT, hot_col=LIST):
        """Source lines with optional line numbers. `hot` maps to highlighted rows."""
        gutter = 0
        if first is not None:
            gutter = font("mono", size).getlength(str(first + len(lines)) + "  ")
        for i, s in enumerate(lines):
            row = y + i * step
            on = PANEL
            if i in hot:
                on = mix(PANEL, hot_col, 0.12)
                self.rect(x - 8, row - 4, limit - 14, row + step - 6, on, on=on)
            if first is not None:
                self.text(x, row, str(first + i), size, "mono", (128, 142, 136), a, on=on)
            cx = x + gutter
            for word, col, face in tokens(s):
                cx = self.text(cx, row, word, size, face, col, a, on=on, limit=limit - 10)


KEYWORDS = set("const let var for of return if else new export function import from func package while".split())


def tokens(s):
    for part in re.findall(r'//.*|"[^"]*"|`[^`]*`|\w+|\s+|[^\w\s"`]+|.', s):
        if part in KEYWORDS:
            yield part, INK, "monob"
        elif part[0] in "\"`":
            yield part, GOOD, "mono"
        elif part.startswith("//"):
            yield part, MUTED, "mono"
        elif part.isdigit():
            yield part, ETH, "mono"
        else:
            yield part, INK, "mono"


def wrap(s, size=26, width=RIGHT - LEFT):
    f, lines = font("sansb", size), [""]
    for word in s.split():
        trial = (lines[-1] + " " + word).strip()
        if f.getlength(trial) <= width:
            lines[-1] = trial
        else:
            lines.append(word)
    return lines


def excerpt(key):
    e = FACTS["excerpts"][key]
    end = f"-{e['end']}" if e["end"] != e["start"] else ""
    return e["text"], e["start"], f"{e['file']}:{e['start']}{end} @ {FACTS['sha'][:7]}"


class Video:
    """Scenes are (seconds, draw(canvas, local_time), [(start, end, caption), ...])."""

    def __init__(self, name, title, scenes):
        self.name, self.title, self.scenes = name, title, scenes
        self.length = sum(s[0] for s in scenes)

    def cues(self):
        at = 0.0
        for seconds, _, caps in self.scenes:
            for start, end, s in caps:
                yield round(at + start, 3), round(at + end, 3), s
            at += seconds

    def frame(self, now, log=None):
        at = 0.0
        for seconds, draw, caps in self.scenes:
            if now < at + seconds or seconds is self.scenes[-1][0] and draw is self.scenes[-1][1]:
                break
            at += seconds
        t = now - at
        c = Canvas(log)
        draw(c, t)
        # The last scene holds its final frame instead of fading away.
        last = draw is self.scenes[-1][1]
        gone = 0 if last else max(0.0, (t - (seconds - FADE)) / FADE)
        if gone > 0:
            c.im = Image.blend(c.im, Image.new("RGB", (W, H), PAPER), min(1, gone))
            c.d = ImageDraw.Draw(c.im)
        c.rect(0, CAPTION_TOP, W, H, INK)
        for start, end, s in caps:
            if start <= t < end:
                lines = wrap(s)
                y = CAPTION_TOP + (H - CAPTION_TOP) / 2 - 17 * (len(lines) - 1)
                for i, line in enumerate(lines):
                    c.text(LEFT, y + 34 * i, line, 26, "sansb", (255, 255, 255), anchor="lm", on=INK)
        return c.im


def vtt(video):
    stamp = lambda s: f"{int(s // 3600):02}:{int(s // 60 % 60):02}:{s % 60:06.3f}"
    out = ["WEBVTT", "", f"NOTE {video.title}", ""]
    for i, (start, end, s) in enumerate(video.cues(), 1):
        out += [str(i), f"{stamp(start)} --> {stamp(end)}", "\n".join(wrap(s)), ""]
    return "\n".join(out)
