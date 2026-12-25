#!/usr/bin/env python3
"""Rebuild data/facts.json from unpacked sources. Reads files only; runs nothing.

  python3 -I derive.py --main DIR --v001 DIR --packages DIR --out data/facts.json
  python3 -I derive.py ... --check      compare with the checked-in file

DIR contents are described in README.md ("Rebuild the figures").
"""
import argparse, collections, glob, json, pathlib, re, sys

MAIN_SHA = "408e4c73736166d249c5f971f3c21719476d1209"
HERE = pathlib.Path(__file__).resolve().parent
EXCERPTS = {
    "merge": ("scripts/generate.ts", 21, 26),
    "emit_id": ("scripts/generate.ts", 228, 233),
    "ts_lookup": ("src/chains.ts", 103047, 103050),
    "ts_index": ("src/chains.ts", 103043, 103045),
    "ts_const": ("src/chains.ts", 174, 174),
    "ts_shortname": ("src/chains.ts", 7428, 7429),
    "go_lookup": ("src/chains.go", 82520, 82534),
}


def read(path):
    return pathlib.Path(path).read_text(encoding="utf-8")


def const_ids(path):
    return [int(x) for x in re.findall(r"^export const CHAIN_ID_\w+ = (\d+);", read(path), re.M)]


def record_ids(path):
    return {int(x) for x in re.findall(r'"?\bchainId"?:\s*(\d+)', read(path))}


def probes(ids, target):
    """Same half-open search as GetChainByID in src/chains.go."""
    low, high, out = 0, len(ids), []
    while low < high:
        mid = low + (high - low) // 2
        out.append([low, high, mid, ids[mid]])
        if ids[mid] == target:
            break
        if ids[mid] < target:
            low = mid + 1
        else:
            high = mid
    return out


def rle(text):
    return [[m.group(1), len(m.group(0))] for m in re.finditer(r"(.)\1*", text)]


def derive(main, v001, packages):
    main, v001, packages = map(pathlib.Path, (main, v001, packages))
    layers = {k: json.loads(read(main / f"data/{f}.json")) for k, f in
              {"compat": "compatibility", "eth": "ethereum-lists", "list": "chainlist"}.items()}
    sets = {k: {c["chainId"] for c in v["chains"]} for k, v in layers.items()}
    ids = const_ids(main / "src/chains.ts")
    assert ids == sorted(sets["compat"] | sets["eth"] | sets["list"]), "registry differs from its layers"
    old = const_ids(v001 / "src/chains.ts")
    assert set(old) <= set(ids)
    # Winning layer per record, in registry order. Upper case: already in v0.0.1.
    owner = "".join("l" if i in sets["list"] else "e" if i in sets["eth"] else "c" for i in ids)
    owner = "".join(o.upper() if i in set(old) else o for o, i in zip(owner, ids))
    hist = collections.Counter(len(probes(ids, i)) for i in ids)
    pick = lambda k: next(c for c in layers[k]["chains"] if c["chainId"] == 143)
    slim = lambda c: {"name": c["name"], "shortName": c["shortName"], "rpcs": len(c["rpc"]), "explorers": [e["name"] for e in c["explorers"]]}
    line = lambda f: next(n for n, s in enumerate(read(main / f).splitlines(), 1) if s.strip() == '"chainId": 143,')
    go = read(main / "src/chains.go")
    go_record = go[go.index("var Monad143 = Chain{"):]
    go_record = go_record[:go_record.index("\n}\n")]
    viem = set()
    for path in glob.glob(str(packages / "viem/chains/definitions/*.ts")):
        found = re.search(r"\bid:\s*([\d_]+)", read(path))
        if found:
            viem.add(int(found[1].replace("_", "")))
    excerpts = {}
    for key, (file, start, end) in EXCERPTS.items():
        excerpts[key] = {"file": file, "start": start, "end": end,
                         "text": [s.replace("\t", "    ") for s in read(main / file).splitlines()[start - 1:end]]}
    return {
        "sha": MAIN_SHA,
        "registry": len(ids),
        "v001": len(old),
        "v001_has_eth": 1 in old, "v001_has_base": 8453 in old, "v001_has_monad": 143 in old,
        "layers": {k: {"records": len(v), "revision": layers[k]["revision"]} for k, v in sets.items()},
        "shared": len(sets["eth"] & sets["list"]),
        "list_only": len(sets["list"] - sets["eth"]),
        "won": {k: owner.lower().count(k[0]) for k in ("compat", "eth", "list")},
        "owner_rle": rle(owner),
        "monad": {"eth": slim(pick("eth")) | {"line": line("data/ethereum-lists.json")},
                  "list": slim(pick("list")) | {"line": line("data/chainlist.json")},
                  "go_rpcs": len(re.findall(r'"https?://', go_record.split("NativeCurrency:")[0])),
                  "index": ids.index(143), "probes": probes(ids, 143)},
        "missing_229": 229 not in ids,
        "probe_hist": [hist[k] for k in range(1, max(hist) + 1)],
        "probe_mean": round(sum(k * v for k, v in hist.items()) / len(ids), 2),
        "packages": {
            "viem": len(viem),
            "eth-chains": len(record_ids(packages / "eth-chains/dist/src/chains.js")),
            "evm-chains": len(record_ids(packages / "evm-chains/dist/cjs/chains.js")),
            "@tevm/chains": len(record_ids(packages / "tevm-chains/src/chains.js")),
        },
        "excerpts": excerpts,
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for flag in ("main", "v001", "packages"):
        ap.add_argument("--" + flag, required=True)
    ap.add_argument("--out", default=str(HERE / "data/facts.json"))
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    facts = derive(a.main, a.v001, a.packages)
    if a.check:
        same = json.loads(read(a.out)) == facts
        print("facts.json", "matches the sources" if same else "DIFFERS from the sources")
        sys.exit(0 if same else 1)
    flat = json.dumps(facts, separators=(",", ":"))
    pathlib.Path(a.out).write_text(flat.replace('],"', '],\n"').replace('},"', '},\n"') + "\n", encoding="utf-8")
    print("wrote", a.out)
