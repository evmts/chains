"""Product: look up Monad (chain 143) and confirm the answer. Outputs are recorded in demo/."""
from kit import (FACTS as F, GOOD, HERE, INK, LEFT, LIST, MUTED, PANEL, RIGHT, Video, font, ramp)

TS = (HERE / "demo/lookup.ts").read_text(encoding="utf-8").splitlines()
TS_OUT = (HERE / "demo/output-ts.txt").read_text(encoding="utf-8").splitlines()
GO = [s.replace("\t", "    ") for s in (HERE / "demo/main.go").read_text(encoding="utf-8").splitlines()]
GO_OUT = (HERE / "demo/output-go.txt").read_text(encoding="utf-8").splitlines()


def typed(c, x, y, s, t, start, size=20, rate=60, on=PANEL):
    """A command that appears as if typed; returns True when finished."""
    n = int(max(0, t - start) * rate)
    if n > 0:
        c.text(x, y, "$ " + s[:n], size, "monob", a=1, on=on)
    return n >= len(s)


def goal(c, t):
    c.text(LEFT, 120, "What is chain 143?", 60, "monob", a=ramp(t, 0.1))
    for i, (q, at) in enumerate([("Its name and currency", 0.9), ("An RPC URL", 1.4), ("A block explorer", 1.9)]):
        c.rect(LEFT, 254 + i * 58, LEFT + 14, 268 + i * 58, LIST, a=ramp(t, at))
        c.text(LEFT + 34, 244 + i * 58, q, 30, "sans", a=ramp(t, at))
    c.text(LEFT, 470, "Answered from local data with @tevm/chains, in TypeScript and Go.", 24, "sans", MUTED, ramp(t, 2.5))


def install(c, t):
    c.title("1. Install from a commit", t, "npm latest is 0.0.1, which has 163 chains and no Monad")
    c.panel(LEFT, 142, RIGHT, 400, "terminal, Bun 1.4.5", ramp(t, 0.2))
    x = LEFT + 24
    typed(c, x, 186, "bun add \\", t, 0.8)
    n = int(max(0, t - 1.1) * 60)
    c.text(x + 24, 218, ("https://codeload.github.com/evmts/chains/tar.gz/" + F["sha"])[:n], 20, "monob", on=PANEL)
    a = ramp(t, 3.2)
    c.text(x, 272, "installed @tevm/chains@https://codeload.github.com/evmts/chains/tar.gz/", 20, "mono", a=a, on=PANEL)
    c.text(x + 24, 302, F["sha"], 20, "mono", a=a, on=PANEL)
    c.text(x, 350, "2 packages installed", 20, "mono", a=a, on=PANEL)
    a = ramp(t, 5.8)
    c.text(LEFT, 430, "README short form", 21, "sansb", a=a)
    c.text(LEFT + 210, 430, "bun add github:evmts/chains", 20, "mono", a=a)
    c.text(LEFT, 466, "It was tried here and failed: this sandbox cannot reach the GitHub API it uses.", 21, "sans", a=a)
    c.text(LEFT, 496, "The URL above installs the same repository at a fixed commit.", 21, "sans", a=a)
    c.source("commands run 25 Dec 2026; output line-wrapped; npm registry read 25 Dec 2026", t)


def find(c, t):
    c.title("2. Find the constant by ID", t, "Names join the upstream short name and the ID, so search instead of guessing")
    c.panel(LEFT, 150, RIGHT, 326, "terminal", ramp(t, 0.2))
    typed(c, LEFT + 24, 196, "grep -m1 ' = 143;' node_modules/@tevm/chains/src/chains.d.ts", t, 0.7)
    a = ramp(t, 2.4)
    c.text(LEFT + 24, 256, "export declare const CHAIN_ID_MONAD143 = 143;", 24, "mono", a=a, on=PANEL)
    x = LEFT
    for s, note, col, at in [("CHAIN_ID_", "prefix", MUTED, 3.4), ("MONAD", "short name", LIST, 3.9), ("143", "chain ID", GOOD, 4.4)]:
        a = ramp(t, at)
        end = c.text(x, 386, s, 52, "monob", col, a)
        wide = font("monob", 52).getlength(s)
        c.rect(x, 454, x + wide - 6, 457, col, a=a)
        c.text(x, 468, note, 22, "sans", col, a)
        x += wide
    c.source("src/chains.d.ts in the installed package, 408e4c7", t)


def write(c, t):
    c.title("3. Write the lookup", t)
    c.panel(LEFT, 104, RIGHT, 566, "lookup.ts", ramp(t, 0.2))
    x, y, step = LEFT + 24, 150, 40
    # Lines appear in reading order; the two halves match the captions.
    for i, s in enumerate(TS):
        at = 0.5 + i * 0.35 if i < 7 else 5.8 + (i - 7) * 0.35
        c.code(x, y + i * step, [s], a=ramp(t, at), size=22)
    c.source("experiments/videos/chains/demo/lookup.ts", t)


def run(c, t):
    c.title("4. Run it", t)
    c.panel(LEFT, 104, RIGHT, 566, "terminal, recorded in demo/output-ts.txt", ramp(t, 0.2))
    x = LEFT + 24
    done = typed(c, x, 150, "bun lookup.ts", t, 0.5, 22, 30)
    notes = ["name and currency symbol", "first RPC URL", "first explorer", "chains in the registry",
             "229 is not a listed chain", "1.5 is not a valid ID"]
    for i, (s, note) in enumerate(zip(TS_OUT, notes)):
        at = 1.3 if i < 3 else 5.4
        hot = i < 3
        c.text(x, 204 + i * 58, s, 26, "monob", INK, ramp(t, 1.2, 0.2) if done else 0, on=PANEL)
        a = ramp(t, at + (i % 3) * 0.5)
        c.text(640, 208 + i * 58, note, 23, "sans", INK if hot else MUTED, a, on=PANEL)
    c.source("run 25 Dec 2026 against 408e4c7", t)


def verify(c, t):
    c.title("5. Check that it worked", t)
    rows = [("allChains.length", "3262", "163 means you installed npm 0.0.1", 0.5),
            ("getChainById(229)", "undefined", "Unknown ID: no record, no exception", 2.6),
            ("getChainById(1.5)", "undefined", "Not a positive safe integer", 3.6)]
    c.text(LEFT, 118, "expression", 18, "sans", MUTED, ramp(t, 0.3))
    c.text(440, 118, "expected", 18, "sans", MUTED, ramp(t, 0.3))
    for i, (expr, want, why, at) in enumerate(rows):
        y, a = 152 + i * 78, ramp(t, at)
        c.text(LEFT, y, expr, 25, "monob", a=a)
        c.text(440, y, want, 25, "monob", GOOD, a)
        c.text(660, y + 2, why, 23, "sans", a=a)
        c.rect(LEFT, y + 52, RIGHT, y + 53, (196, 205, 201), a=a)
    a = ramp(t, 6.0)
    c.panel(LEFT, 400, RIGHT, 556, "what a lookup does not tell you", a)
    c.text(LEFT + 24, 448, "The RPC list is copied from upstream registries.", 23, "sans", a=a, on=PANEL)
    c.text(LEFT + 24, 484, "Nothing here tests that an endpoint is up. Try one before you rely on it.", 23, "sans", a=a, on=PANEL)
    c.text(LEFT + 24, 518, "No RPC endpoint was contacted for this video.", 20, "sans", MUTED, a, on=PANEL)
    c.source("demo/output-ts.txt; skills/tevm-chains/SKILL.md at 408e4c7, RPC URLs", t)


def go(c, t):
    c.title("6. The same lookup in Go", t)
    c.panel(LEFT, 104, RIGHT, 390, "demo/main.go, inside main()", ramp(t, 0.2))
    body = [s[4:] for s in GO[GO.index("func main() {") + 1:-1]]
    c.code(LEFT + 24, 146, ['import chains "github.com/evmts/chains/src"', ""] + body, a=ramp(t, 0.5), size=20, step=38)
    c.panel(LEFT, 406, 660, 566, "go run .   (Go 1.27.5)", ramp(t, 2.4), GOOD)
    for i, s in enumerate(GO_OUT):
        c.text(LEFT + 24, 446 + i * 36, s, 23, "monob", a=ramp(t, 2.8), on=PANEL)
    a = ramp(t, 4.6)
    c.text(692, 420, "Same name, URL and registry size", 23, "sansb", a=a)
    c.text(692, 456, "A missing ID returns nil, so check", 22, "sans", a=a)
    c.text(692, 484, "before you read a field.", 22, "sans", a=a)
    c.text(692, 526, "Zig has the same lookup. Not run here.", 21, "sans", MUTED, a)
    c.source("run 25 Dec 2026 against 408e4c7; output in demo/output-go.txt", t)


VIDEO = Video("product", "@tevm/chains: look up a chain and check the answer", [
    (6, goal, [(0.3, 5.6, "You have a chain ID, 143, and need its currency, an RPC URL and an explorer.")]),
    (11, install, [(0.3, 5.4, "Install from a commit. The npm release is too old to include this chain."),
                   (5.6, 10.6, "The README has a shorter command. It could not run in this sandbox.")]),
    (9, find, [(0.3, 3.2, "Search the type declarations for the ID."),
               (3.4, 8.6, "The match is CHAIN_ID_MONAD143: a short name followed by the chain ID.")]),
    (11, write, [(0.3, 5.4, "Pass the constant to getChainById, then read fields from the record."),
                 (5.6, 10.6, "Add three checks: the registry size, an unknown ID and an invalid ID.")]),
    (10, run, [(0.3, 5.0, "The first three lines answer the question: Monad, MON, an RPC URL and an explorer."),
               (5.2, 9.6, "The last three lines are the checks. All of this is recorded output.")]),
    (12, verify, [(0.3, 5.6, "3262 confirms the full registry. Both bad IDs return undefined."),
                  (5.8, 11.6, "A correct lookup does not prove that an RPC endpoint is online. Test that separately.")]),
    (11, go, [(0.3, 4.4, "In Go, call GetChainByID with the matching constant."),
              (4.6, 10.8, "It gives the same answer. Unknown IDs return nil instead of undefined.")]),
])
