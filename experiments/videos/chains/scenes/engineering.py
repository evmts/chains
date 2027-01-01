"""Engineering: follow getChainById(143) from upstream snapshots to the returned record."""
from kit import (COMPAT, ETH, FACTS as F, FAINT, GOOD, INK, LEFT, LIST, MUTED, PANEL, RIGHT, RULE,
                 Video, excerpt, mix, ramp)

M = F["monad"]


def box(c, x0, y0, x1, y1, head, note, a, col=INK):
    c.panel(x0, y0, x1, y1, None, a, col)
    c.text(x0 + 20, y0 + 14, head, 20, "monob", a=a, on=PANEL, limit=x1 - 8)
    c.text(x0 + 20, y0 + 44, note, 18, "sans", MUTED, a, on=PANEL, limit=x1 - 8)


def overview(c, t):
    c.title("One call: getChainById(143)", t, "Everything left of the lookup happens before release, not at run time")
    files = [("compatibility.json", "3 records", COMPAT), ("ethereum-lists.json", "2,941 records", ETH), ("chainlist.json", "563 records", LIST)]
    for i, (n, s, col) in enumerate(files):
        y = 168 + i * 116
        box(c, LEFT, y, 350, y + 84, n, s, ramp(t, 0.4 + i * 0.3), col)
        k = ramp(t, 1.8, 0.8)
        c.arrow([(352, y + 42), (400, y + 42), (400, 326), (444, 326)] if i != 1 else [(352, 326), (444, 326)], k)
    box(c, 452, 284, 696, 368, "generate.ts", "merge, sort, emit", ramp(t, 2.0))
    outs = [("chains.ts", "index by ID"), ("chains.zig", "binary search"), ("chains.go", "binary search")]
    for i, (n, s) in enumerate(outs):
        y = 168 + i * 116
        k = ramp(t, 3.2, 0.8)
        c.arrow([(698, 326), (744, 326), (744, y + 42), (784, y + 42)] if i != 1 else [(698, 326), (784, 326)], k)
        box(c, 792, y, 984, y + 84, n, s, ramp(t, 3.4))
        c.arrow([(986, y + 42), (1026, y + 42)], ramp(t, 4.6, 0.5))
    a = ramp(t, 4.8)
    c.panel(1034, 168, RIGHT, 484, None, a, GOOD)
    c.text(1056, 196, "lookup", 20, "monob", a=a, on=PANEL)
    c.text(1056, 236, "143", 44, "monob", GOOD, a, on=PANEL)
    c.text(1056, 312, "one record,", 20, "sans", a=a, on=PANEL)
    c.text(1056, 338, "or nothing", 20, "sans", a=a, on=PANEL)
    c.text(LEFT, 530, "The checked-in files are the only input, so lookups never use the network.", 22, "sans", a=ramp(t, 5.4))
    c.source("scripts/generate.ts:14-27 and docs/architecture.md at 408e4c7", t)


def two_records(c, t):
    c.title("Two snapshots describe chain 143", t)
    for x0, x1, key, file, col, at in [(LEFT, 624, "eth", "data/ethereum-lists.json", ETH, 0.4), (656, RIGHT, "list", "data/chainlist.json", LIST, 1.6)]:
        r, a = M[key], ramp(t, at)
        c.panel(x0, 116, x1, 486, f"{file}:{r['line']}", a, col)
        for i, (k, v) in enumerate([("chainId", "143"), ("shortName", f'"{r["shortName"]}"'), ("rpc", f"{r['rpcs']} URL" + "s" * (r["rpcs"] > 1)),
                                    ("explorers", r["explorers"][0]), ("", r["explorers"][1]), ("", r["explorers"][2])]):
            y = 170 + i * 48
            differs = i in (1, 2, 5)
            c.text(x0 + 28, y, k, 23, "mono", MUTED, a, on=PANEL)
            c.text(x0 + 210, y, v, 23, "monob" if differs else "mono", mix(INK, col, ramp(t, 4.8)) if differs else INK, a, on=PANEL)
    c.text(LEFT, 516, "They agree on the ID, but not on the short name, RPC list or third explorer.", 23, "sans", a=ramp(t, 4.8))
    c.source("line numbers point at \"chainId\": 143 in each file, 408e4c7", t)


def merge(c, t):
    c.title("The later layer wins", t)
    text, first, cite = excerpt("merge")
    c.panel(LEFT, 104, RIGHT, 334, cite, ramp(t, 0.2))
    step = 0 if t < 2.2 else 1 if t < 4.0 else 2 if t < 6.2 else 3
    hot, col = [((0,), COMPAT), ((1,), ETH), ((2,), LIST), ((3, 4, 5), INK)][step]
    c.code(LEFT + 24, 146, text, a=ramp(t, 0.4), size=20, first=first, hot=hot, hot_col=col)
    c.text(LEFT, 362, "byId, slot 143", 22, "monob", a=ramp(t, 1.0))
    states = [("legacy.chains", "no record", COMPAT), ("ethereumLists.chains", '"mon", 1 RPC URL', ETH), ("snapshot.chains", '"monad", 7 RPC URLs', LIST)]
    for i, (layer, value, col) in enumerate(states):
        x, a = LEFT + i * 392, ramp(t, [1.0, 2.2, 4.0][i])
        c.panel(x, 398, x + 356, 492, None, a, col)
        c.text(x + 22, 412, "after " + layer, 18, "mono", MUTED, a, on=PANEL)
        c.text(x + 22, 446, value, 23, "monob", col if i else MUTED, a, on=PANEL)
        if i:
            c.arrow([(x - 34, 445), (x - 8, 445)], a)
    c.text(LEFT, 522, "Sorting by chain ID then puts record 143 at index 142 of 3,262.", 23, "sansb", a=ramp(t, 6.2))
    c.source("scripts/generate.ts and data/*.json at 408e4c7", t)


def emit(c, t):
    c.title("The record becomes a constant", t)
    text, first, cite = excerpt("emit_id")
    text = [s[4:] for s in text]
    c.panel(LEFT, 104, RIGHT, 334, cite, ramp(t, 0.2))
    c.code(LEFT + 24, 146, text, a=ramp(t, 0.4), size=20, first=first, hot=(1, 2) if t < 4.8 else (5,), hot_col=LIST if t < 4.8 else GOOD)
    for i, (s, note, at) in enumerate([('"monad" + 143', "winning short name and ID", 1.6), ("monad143", "constName", 2.6), ("MONAD143", "constantName", 3.6)]):
        x, a = LEFT + i * 392, ramp(t, at)
        c.text(x, 364, s, 28, "monob", LIST, a)
        c.text(x, 402, note, 20, "sans", MUTED, a)
        if i:
            c.arrow([(x - 62, 382), (x - 24, 382)], a)
    a = ramp(t, 4.8)
    c.panel(LEFT, 448, RIGHT, 562, excerpt("ts_const")[2], a, GOOD)
    c.code(LEFT + 24, 496, excerpt("ts_const")[0], a=a, size=26)
    c.source("both files at 408e4c7; excerpt indentation reduced", t)


def ts_lookup(c, t):
    c.title("TypeScript: a guard, then one index read", t)
    text, first, cite = excerpt("ts_lookup")
    c.panel(LEFT, 104, RIGHT, 278, cite, ramp(t, 0.2))
    c.code(LEFT + 24, 146, text, a=ramp(t, 0.4), size=20, first=first, hot=(1,) if t < 5.4 else (2,), hot_col=INK if t < 5.4 else GOOD)
    a = ramp(t, 1.4)
    c.text(LEFT, 312, "input", 19, "sans", MUTED, a)
    c.text(330, 312, "guard", 19, "sans", MUTED, a)
    c.text(700, 312, "result", 19, "sans", MUTED, a)
    for i, (v, g, r, at) in enumerate([("1.5", "stopped", "undefined", 1.6), ("229", "passes", "undefined, no such key", 2.6), ("143", "passes", "the Monad record", 5.4)]):
        y, a = 346 + i * 54, ramp(t, at)
        c.text(LEFT, y, v, 27, "monob", a=a)
        c.text(330, y, g, 25, "mono", LIST if g == "stopped" else INK, a)
        c.text(700, y, r, 25, "monob", GOOD if i == 2 else MUTED, a)
        c.rect(LEFT, y + 42, RIGHT, y + 43, RULE, a=a)
    c.text(LEFT, 530, "chainById is built once, when the module loads (src/chains.ts:103043-103045).", 21, "sans", a=ramp(t, 6.4))
    c.source("src/chains.ts at 408e4c7; results from demo/output-ts.txt", t)


def go_lookup(c, t):
    c.title("Go: 11 probes to reach index 142", t)
    text, first, cite = excerpt("go_lookup")
    c.panel(LEFT, 104, 644, 566, cite, ramp(t, 0.2))
    probes = M["probes"]
    n = min(len(probes), int(max(0, t - 2.0) / 0.75) + 1) if t >= 2.0 else 0
    hot = ()
    if n:
        value = probes[n - 1][3]
        hot = (4, 5) if value == 143 else (7, 8) if value < 143 else (9, 10)
    c.code(LEFT + 20, 142, text, a=ramp(t, 0.4), size=17, step=28, first=first, hot=hot, limit=644, hot_col=GOOD if n == len(probes) else INK)
    a = ramp(t, 1.2)
    for x, s in [(672, "probe"), (738, "window [low, high)"), (944, "ID at mid"), (1072, "143 is")]:
        c.text(x, 110, s, 18, "sans", MUTED, a)
    for i, (low, high, mid, value) in enumerate(probes[:n]):
        y, a = 142 + i * 37, ramp(t, 2.0 + i * 0.75, 0.3)
        word, col = ("here", GOOD) if value == 143 else ("higher", INK) if value < 143 else ("lower", INK)
        c.text(672, y, f"{i + 1:>2}", 20, "mono", MUTED, a)
        c.text(738, y, f"[{low}, {high})", 20, "mono", a=a)
        c.text(944, y, str(value), 20, "monob", a=a)
        c.text(1072, y, word, 20, "monob", col, a)
    c.source("src/chains.go at 408e4c7 (tabs shown as 4 spaces); probes recomputed by derive.py", t)


def histogram(c, t):
    c.title("Every listed chain is found in 12 probes or fewer", t, "Binary-search probes needed for each of the 3,262 IDs")
    hist, base, top = F["probe_hist"], 500, 170
    c.rect(LEFT, base, RIGHT, base + 2, INK, a=ramp(t, 0.2))
    for i, n in enumerate(hist):
        x = LEFT + 12 + i * 95
        k = ramp(t, 0.5 + i * 0.12, 0.7)
        if k <= 0:
            continue
        height = max(2, (base - top) * n / 1215 * k)
        hot = i == 10 and t > 5.0
        c.rect(x, base - height, x + 74, base - 1, GOOD if hot else MUTED)
        c.text(x + 37, base - height - 8, f"{n:,}", 20, "monob", a=k, anchor="mb")
        c.text(x + 37, base + 10, str(i + 1), 20, "mono", a=k, anchor="ma")
    c.text(LEFT, 540, "probes", 20, "sans", MUTED, ramp(t, 0.5))
    a = ramp(t, 5.0)
    c.text(LEFT, 180, "Mean 10.75 probes", 28, "monob", a=a)
    c.text(LEFT, 222, "Upper limit for 3,262 records: 12", 23, "sans", a=a)
    c.text(LEFT, 256, "Chain 143 needs 11", 23, "sansb", GOOD, a)
    c.source("computed by derive.py from src/chains.ts at 408e4c7; bench/run.ts reports the same mean and limit", t)


def agree(c, t):
    c.title("The two languages return the same chain", t)
    a = ramp(t, 0.4)
    for x, s in [(LEFT, "field"), (420, "TypeScript"), (820, "Go")]:
        c.text(x, 110, s, 19, "sans", MUTED, a)
    for i, (k, x, y) in enumerate([("name", "Monad", "Monad"), ("symbol", "MON", "MON"), ("RPC URLs", str(M["list"]["rpcs"]), str(M["go_rpcs"])), ("ID 229", "undefined", "nil")]):
        yy, a = 144 + i * 54, ramp(t, 0.6 + i * 0.4)
        c.text(LEFT, yy, k, 24, "sans", a=a)
        c.text(420, yy, x, 25, "monob", GOOD, a)
        c.text(820, yy, y, 25, "monob", GOOD, a)
        c.rect(LEFT, yy + 42, RIGHT, yy + 43, FAINT, a=a)
    a = ramp(t, 4.8)
    c.panel(LEFT, 386, RIGHT, 562, "bun bench/run.ts --smoke --json, parity gate, run 25 Dec 2026", a, GOOD)
    c.text(LEFT + 24, 424, "6,533 lookups, 4 TypeScript paths, 0 differences", 27, "monob", a=a, on=PANEL)
    c.text(LEFT + 24, 474, "The paths: getChainById, chainById, a linear scan and a port of the Go and Zig search.", 21, "sans", a=a, on=PANEL)
    c.text(LEFT + 24, 510, "Zig, Lean and Z3 checks exist in the repository but were not run here.", 21, "sans", a=a, on=PANEL)
    c.source("demo/output-*.txt, src/chains.go and bench/run.ts at 408e4c7", t)


VIDEO = Video("engineering", "@tevm/chains: how getChainById(143) gets its answer", [
    (10, overview, [(0.3, 4.6, "Three data files are merged by a generator into source for each language."),
                    (4.8, 9.6, "At run time, a lookup only reads the generated constants.")]),
    (9, two_records, [(0.3, 4.6, "Follow chain 143, Monad. Both upstream registries have a record for it."),
                      (4.8, 8.6, "The two records differ, so the generator has to pick one.")]),
    (11, merge, [(0.3, 6.0, "It writes each layer into one Map keyed by chain ID. Chainlist goes last and replaces the record."),
                 (6.2, 10.6, "Then it sorts by ID. The Go and Zig lookups depend on that order.")]),
    (9, emit, [(0.3, 4.6, "The winning short name and the chain ID together form the name."),
               (4.8, 8.6, "The generator writes that name out as a TypeScript constant.")]),
    (10, ts_lookup, [(0.3, 5.2, "In TypeScript, the guard rejects anything that is not a positive safe integer."),
                     (5.4, 9.6, "143 passes, and one read of chainById returns the record.")]),
    (13, go_lookup, [(0.3, 5.8, "Go searches the sorted array instead, narrowing the window at each probe."),
                     (6.0, 12.6, "Chain 143 is matched on probe 11, at index 142.")]),
    (10, histogram, [(0.3, 4.8, "Repeating that search for every ID shows how the cost is spread."),
                     (5.0, 9.6, "The mean is 10.75 probes and none needs more than 12.")]),
    (10, agree, [(0.3, 4.6, "Both lookups give the same answer for chain 143."),
                 (4.8, 9.7, "The benchmark's parity check also ran here and found no differences.")]),
])
