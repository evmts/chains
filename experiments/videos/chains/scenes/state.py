"""State: the registry on main has outgrown the published release."""
import functools

from PIL import Image, ImageDraw

from kit import (COMPAT, ETH, FACTS as F, FAINT, INK, LEFT, LIST, MUTED, PANEL, PAPER, RIGHT, RULE,
                 Video, font, mix, ramp)

COLS, CELL = 96, 12
OTHER = (142, 157, 151)
OWNER = "".join(ch * n for ch, n in F["owner_rle"])
COLOR = {"e": ETH, "l": LIST, "c": COMPAT}


@functools.lru_cache(None)
def grid(mode):
    """One square per registry record in chain ID order."""
    rows = -(-len(OWNER) // COLS)
    im = Image.new("RGB", (COLS * CELL, rows * CELL), PAPER)
    d = ImageDraw.Draw(im)
    for i, ch in enumerate(OWNER):
        x, y = i % COLS * CELL, i // COLS * CELL
        if mode == "release":
            col = INK if ch.isupper() else FAINT
        else:
            col = COLOR[ch.lower()]
        d.rectangle((x, y, x + CELL - 3, y + CELL - 3), fill=col)
    return im


def intro(c, t):
    c.text(LEFT, 150, "@tevm/chains", 76, "monob", a=ramp(t, 0.1))
    c.text(LEFT, 258, "EVM chain metadata as constants for TypeScript, Zig and Go", 30, "sans", a=ramp(t, 0.5))
    c.text(LEFT, 356, "State of the project, 25 December 2026", 24, "sansb", a=ramp(t, 1.0))
    c.text(LEFT, 392, f"Measured at evmts/chains commit {F['sha'][:7]} (18 December 2026)", 24, "sans", MUTED, ramp(t, 1.0))
    im = grid("layer").crop((0, 0, COLS * CELL, 8 * CELL))
    wide = int(COLS * CELL * ramp(t, 1.4, 2.5))
    if wide:
        c.im.paste(im.crop((0, 0, wide, 8 * CELL)), (LEFT, 470))


def growth(c, t):
    c.title("163 chains became 3,262", t, "Each square is one chain, in chain ID order")
    full = grid("layer")
    top = 140
    c.im.paste(Image.blend(Image.new("RGB", full.size, PAPER), grid("release"), ramp(t, 0.4)), (LEFT, top))
    # Rows fill in top to bottom once the release has been shown.
    rows = int(full.height * min(1, max(0, (t - 5.2) / 2.6)))
    if rows:
        c.im.paste(full.crop((0, 0, full.width, rows)), (LEFT, top))
    if t < 5.2:
        c.text(LEFT, 558, "v0.0.1, 2 November 2025: 163 chains (dark squares)", 22, "sansb", a=ramp(t, 0.8))
    else:
        c.text(LEFT, 558, "main, 18 December 2026: 3,262 chains", 22, "sansb", a=ramp(t, 5.4))
        for x, name, col in [(630, "ethereum-lists", ETH), (820, "Chainlist", LIST), (966, "kept after removal (3)", COMPAT)]:
            c.rect(x, 564, x + 14, 578, col, a=ramp(t, 7.0))
            c.text(x + 22, 560, name, 20, "sans", a=ramp(t, 7.0))
    c.source("src/chains.ts at tag v0.0.1 (d838add) and at main (408e4c7), counted on 25 Dec 2026", t)


def layers(c, t):
    c.title("Three snapshots, one registry", t, "Records in each checked-in file under data/")
    rows = [("ethereum-lists.json", 2941, ETH, "2,941", "2,696 used as is, 245 replaced by Chainlist"),
            ("chainlist.json", 563, LIST, "563", "245 replace a shared ID, 318 are new IDs"),
            ("compatibility.json", 3, COMPAT, "3", "Removed upstream, kept so old imports still work")]
    for i, (name, n, col, label, note) in enumerate(rows):
        y, a = 146 + i * 112, ramp(t, 0.5 + i * 1.6)
        c.text(LEFT, y, name, 22, "monob", a=a)
        long = max(4, 1000 * n / 2941) * ramp(t, 0.5 + i * 1.6, 0.9)
        if a > 0:
            c.rect(LEFT, y + 34, LEFT + long, y + 62, col)
            c.text(LEFT + long + 14, y + 48, label, 26, "monob", col, a, anchor="lm")
        c.text(LEFT, y + 70, note, 20, "sans", MUTED, a)
    a = ramp(t, 5.8)
    c.rect(LEFT, 492, RIGHT, 494, RULE, a=a)
    c.text(LEFT, 512, "2,696 + 563 + 3 = 3,262 distinct chain IDs", 28, "monob", a=a)
    c.source("data/*.json at 408e4c7, 18 Dec 2026", t)


def release(c, t):
    c.title("npm still serves version 0.0.1", t, "Package @tevm/chains on registry.npmjs.org")
    y = 262
    k = ramp(t, 0.5, 2.6)
    c.rect(LEFT, y - 2, LEFT + (RIGHT - LEFT) * k, y + 2, INK)
    # Positions are linear in time from 1 May 2024 to 31 December 2026 (974 days).
    marks = [(20, "21 May 2024", "1.1.0-next.57", ["A viem wrapper with the", "same package name"], MUTED, 0.7),
             (550, "2 Nov 2025", "0.0.1", ["npm latest today,", "163 chains"], MUTED, 1.6),
             (961, "18 Dec 2026", "main 408e4c7", ["package.json says 0.0.2,", "no tag, 3,262 chains"], INK, 2.6)]
    for days, date, name, notes, col, at in marks:
        x = LEFT + (RIGHT - LEFT) * days / 974
        a = ramp(t, at)
        if a <= 0:
            continue
        c.rect(x - 8, y - 8, x + 8, y + 8, col, a=a)
        right = x > 1000
        put = lambda yy, s, size, face, color: c.text(x + 8 if right else x - 8, yy, s, size, face, color, a, anchor="ra" if right else "la")
        put(y - 78, name, 26, "monob", col)
        put(y - 42, date, 20, "sans", INK)
        for i, note in enumerate(notes):
            put(y + 26 + i * 27, note, 21, "sans", INK)
    a = ramp(t, 4.6)
    c.panel(LEFT, 392, RIGHT, 556, "what 0.0.1 is missing", a)
    c.text(LEFT + 24, 444, "Ethereum (1)   not in 0.0.1", 24, "mono", a=a, on=PANEL)
    c.text(LEFT + 24, 484, "Base (8453)    not in 0.0.1", 24, "mono", a=a, on=PANEL)
    c.text(LEFT + 24, 520, "Both are in main.", 20, "sans", MUTED, a, on=PANEL)
    c.source("npm registry metadata and git ls-remote, both read 25 Dec 2026", t)


def rivals(c, t):
    c.title("Chain IDs in each package", t, "Distinct IDs counted in the published files, not popularity")
    rows = [("evmts/chains main", 3262, "18 Dec 2026", INK),
            ("eth-chains 2.0.0", F["packages"]["eth-chains"], "31 May 2023", OTHER),
            ("viem 2.58.15", F["packages"]["viem"], "21 Dec 2026", OTHER),
            ("@tevm/chains 0.0.1", F["packages"]["@tevm/chains"], "2 Nov 2025", INK),
            ("evm-chains 0.2.0", F["packages"]["evm-chains"], "2 Nov 2020", OTHER)]
    for i, (name, n, date, col) in enumerate(rows):
        y, a = 150 + i * 70, ramp(t, 0.5 + i * 0.5)
        c.text(LEFT, y, name, 22, "monob", a=a)
        c.text(LEFT, y + 28, date, 18, "sans", MUTED, a)
        if a > 0:
            long = 700 * n / 3262 * ramp(t, 0.5 + i * 0.5, 0.9)
            c.rect(370, y + 4, 370 + long, y + 40, col)
            c.text(370 + long + 14, y + 22, f"{n:,}", 24, "monob", a=a, anchor="lm")
    c.text(LEFT, 520, "viem ships typed client configs, so a chain there carries more than registry data.", 21, "sans", a=ramp(t, 4.5))
    c.source("npm tarballs and evmts/chains 408e4c7, counted 25 Dec 2026 (see CITATIONS.md)", t)


def adoption(c, t):
    c.title("Adoption is mostly unmeasured here", t, "What public sources showed on 25 December 2026")
    rows = [("Go packages importing it", "0", "pkg.go.dev, Imported by", INK),
            ("npm downloads", "unavailable", "download API not reachable", MUTED),
            ("GitHub stars, forks, contributors", "unavailable", "GitHub API not reachable", MUTED),
            ("Named production users", "unavailable", "none named in the README", MUTED)]
    for i, (what, value, why, col) in enumerate(rows):
        y, a = 150 + i * 92, ramp(t, 0.5 + i * 1.0)
        c.text(LEFT, y + 14, what, 25, "sansb", a=a)
        c.text(560, y + 12, value, 27, "monob", col, a)
        c.text(850, y + 16, why, 21, "sans", MUTED, a)
        c.rect(LEFT, y + 68, RIGHT, y + 69, RULE, a=a)
    c.text(LEFT, 528, "The Go count covers public modules known to pkg.go.dev only.", 20, "sans", MUTED, ramp(t, 4.4))
    c.source("pkg.go.dev/github.com/evmts/chains/src and README.md at 408e4c7", t)


def close(c, t):
    c.text(LEFT, 130, "Until the next npm release,", 46, "monob", a=ramp(t, 0.1))
    c.text(LEFT, 192, "install main at a fixed commit", 46, "monob", a=ramp(t, 0.1))
    a = ramp(t, 0.8)
    c.text(LEFT, 312, "npm 0.0.1", 26, "monob", MUTED, a)
    c.text(LEFT + 300, 312, "163 chains", 26, "mono", a=a)
    c.text(LEFT, 358, "main 408e4c7", 26, "monob", INK, a)
    c.text(LEFT + 300, 358, "3,262 chains", 26, "mono", a=a)
    c.text(LEFT, 470, "Sources and dates for every figure are in CITATIONS.md", 22, "sans", MUTED, ramp(t, 1.4))


VIDEO = Video("state", "@tevm/chains: state of the project, 25 December 2026", [
    (7, intro, [(0.3, 6.6, "@tevm/chains ships EVM chain data as constants. This is its state in December 2026.")]),
    (11, growth, [(0.3, 5.0, "Version 0.0.1, published in November 2025, held 163 chains."),
                  (5.2, 10.6, "By 18 December 2026 the main branch held 3,262, about twenty times as many.")]),
    (12, layers, [(0.3, 5.6, "Most records come from ethereum-lists. DefiLlama Chainlist is laid over it and wins shared IDs."),
                  (5.8, 11.6, "Three removed chains are kept for old imports. Together that makes 3,262 IDs.")]),
    (12, release, [(0.3, 4.4, "The growth has not reached npm. Its latest version is still 0.0.1."),
                   (4.6, 11.6, "That version has no Ethereum and no Base. Version 0.0.2 exists only in the source tree.")]),
    (12, rivals, [(0.3, 5.4, "By chain count, main is well ahead of the other packages compared here."),
                  (5.6, 11.6, "viem covers 715 IDs with typed client settings and was updated four days before this count.")]),
    (12, adoption, [(0.3, 5.0, "Usage is harder to show. pkg.go.dev lists no public Go packages that import it."),
                    (5.2, 11.6, "npm downloads and GitHub stars could not be read, so they are marked unavailable.")]),
    (6, close, [(0.3, 5.8, "Until the next release, use main at a fixed commit to get the full registry.")]),
])
