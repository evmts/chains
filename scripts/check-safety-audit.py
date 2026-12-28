#!/usr/bin/env python3
"""Enforce complete, up-to-date safety audit coverage in SAFETY.md.

Run from anywhere:

    python3 scripts/check-safety-audit.py              # exit 0 or 1
    python3 scripts/check-safety-audit.py --stats      # coverage and proof-tier summary
    python3 scripts/check-safety-audit.py --dump-json  # machine-readable scan output
    python3 scripts/check-safety-audit.py --emit-table # registry rows for the current scan
    python3 scripts/check-safety-audit.py --self-test  # embedded regression tests

What this linter enforces
-------------------------
1. Every production source file listed in `SCAN_FILES` is lexically scanned
   with comments and string literals blanked, so text inside data never counts.
2. Every safety-relevant operation is extracted and grouped by
   `(file, scope)` with an exact, sorted operation-count signature such as
   `fs-write:2, throw:1`. Tracked operations: network access, filesystem reads,
   writes, temp directories and deletion, subprocess execution, parsing of
   untrusted input, argv and environment reads, dynamic code evaluation,
   type-system escapes (TypeScript `as` casts and non-null assertions, Zig
   `@intCast`-family builtins, Go `unsafe`), allocation and release, `unreachable`
   and panics, optional unwraps, indexing of the registry collections, pointers
   into mutable globals, exported mutable collections, process exit, and every
   fail-closed `throw` in the validators.
3. Every scanned `(file, scope)` must appear in `SAFETY.md` between
   `<!-- SAFETY_AUDIT_REGISTRY_START -->` and `<!-- SAFETY_AUDIT_REGISTRY_END -->`
   with:
     - an exactly matching operation signature (adding or removing even one
       operation inside an audited function fails CI),
     - no stale and no duplicate rows,
     - at least one proof-tier tag out of `[FV]`, `[FUZZ]`, `[TEST]`, `[ARG]`,
     - an on-disk path for every artifact a tier tag cites,
     - a substantive safety argument (at least 40 characters, no placeholder).
4. A production file that exists on disk but is neither scanned nor explicitly
   excluded fails the check, so new source files cannot dodge the audit.
"""

from __future__ import annotations

import argparse
import collections
import json
import pathlib
import re
import sys
import tempfile
import unittest

from audit_summary import metrics, summary_errors

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent

REGISTRY_START = "<!-- SAFETY_AUDIT_REGISTRY_START -->"
REGISTRY_END = "<!-- SAFETY_AUDIT_REGISTRY_END -->"
MODULE_SCOPE = "<module>"
TIERS = ("FV", "FUZZ", "TEST", "ARG")
MIN_ARGUMENT_CHARS = 40

# Production sources. Generated registry files are scanned from the first line
# matching `region` to the end of the file: that region holds every executable
# statement (collections, index construction, lookup functions); the lines
# before it are per-chain data literals.
SCAN_FILES: dict[str, dict[str, str]] = {
    "index.ts": {"lang": "ts"},
    "scripts/chainlist.ts": {"lang": "ts"},
    "scripts/generate.ts": {"lang": "ts"},
    "scripts/publish.ts": {"lang": "ts"},
    "scripts/release-plan.ts": {"lang": "ts"},
    "scripts/symbols.ts": {"lang": "ts"},
    "scripts/audit_summary.py": {"lang": "py"},
    "scripts/update-chainlist.ts": {"lang": "ts"},
    "scripts/update-ethereum-lists.ts": {"lang": "ts"},
    "src/chains.ts": {"lang": "ts", "region": r"^export const allChains\b"},
    "src/chains.js": {"lang": "ts", "region": r"^export const allChains\b"},
    "src/chains.zig": {"lang": "zig", "region": r"^pub const all_chains\b"},
    "src/chains.go": {"lang": "go", "region": r"^var AllChains\b"},
    "src/root.zig": {"lang": "zig"},
    "src/main.zig": {"lang": "zig"},
    "src/lookup_cli.zig": {"lang": "zig"},
    "cmd/chains-lookup/main.go": {"lang": "go"},
    "scripts/check-safety-audit.py": {"lang": "py"},
    "verify/smt/run_smt_suite.py": {"lang": "py"},
}

# Files that are deliberately out of scope, with the reason. Anything matching
# `PRODUCTION_GLOBS` that is in neither table fails the check.
EXCLUDED_FILES: dict[str, str] = {
    "src/chains.d.ts": "type declarations only; no executable statements",
    "src/chains_test.go": "Go test, fuzz and benchmark code",
    "cmd/chains-lookup/stream_test.go": "Go CLI subprocess and failure-path tests",
    "cmd/chains-lookup/stream_fuzz_test.go": "Go CLI stream fuzz harness",
    "src/fuzz.zig": "Zig fuzz harness",
    "src/records_test.zig": "Zig test code",
    "src/bench.zig": "Zig benchmark harness",
}
PRODUCTION_GLOBS = ("index.ts", "scripts/*.ts", "scripts/*.py", "src/*", "cmd/*/*.go", "verify/smt/*.py")

COLLECTIONS = r"(?:chainById|allChains|all_chains|AllChains|ChainByID)"

# (operation, regex) per language. Every match counts once.
PATTERNS: dict[str, list[tuple[str, str]]] = {
    "ts": [
        ("net", r"\bfetch\("),
        ("fs-write", r"\b(?:Bun\.write|writeFileSync|linkSync|renameSync|mkdirSync|new Database)\(|(?<![.\w])replace\("),
        ("fs-read", r"\b(?:Bun\.file|readdir|readFileSync|existsSync)\("),
        ("fs-temp", r"\bmkdtemp\("),
        ("fs-delete", r"(?<![.\w])(?:rm|rmSync|unlinkSync)\("),
        ("exec", r"\bBun\.spawn(?:Sync)?\("),
        ("parse", r"\bJSON\.parse\(|\.json\(\)|\bts\.transpileModule\(|\bts\.createSourceFile\("),
        ("argv", r"\b(?:Bun|process)\.argv\b"),
        ("env", r"\bprocess\.env\b"),
        ("dynamic-code", r"\beval\(|\bnew Function\(|(?<![.\w])import\("),
        ("cast", r"\bas\s+(?!const\b)[A-Za-z_{(\[]"),
        ("nonnull", r"[\w\)\]]!(?=[.\)\];,\s\[])(?!\s*=)"),
        ("proto-build", r"\bObject\.fromEntries\("),
        ("exit", r"\bprocess\.exit\("),
        ("throw", r"\bthrow\b"),
        ("index", COLLECTIONS + r"\["),
        ("export-mutable", r"^export const (?:allChains|chainById)\b"),
    ],
    "zig": [
        ("alloc", r"\.alloc\(|\bargsAlloc\(|\bargs\.toSlice\(|\breadFileAlloc\(|\bArenaAllocator\.init\(|\.create\(|\.dupe\("),
        ("free", r"\.deinit\(|\.free\(|\.destroy\("),
        ("cast", r"@(?:intCast|ptrCast|truncate|bitCast|alignCast|constCast|intFromPtr|ptrFromInt)\("),
        ("memcpy", r"@mem(?:cpy|set)\("),
        ("unreachable", r"\bunreachable\b|@panic\("),
        ("unwrap", r"\.\?"),
        ("index", COLLECTIONS + r"\["),
        ("fs-read", r"\breadFileAlloc\("),
        ("argv", r"\bargsAlloc\(|\bargs\.toSlice\("),
        ("parse", r"\bparseInt\("),
        ("io", r"\bstd\.debug\.print\(|\bstdout\(\)"),
    ],
    "go": [
        ("unsafe", r"\bunsafe\."),
        ("panic", r"\bpanic\("),
        ("alias", r"&" + COLLECTIONS + r"\["),
        ("index", COLLECTIONS + r"\["),
        ("alloc", r"\bmake\("),
        ("fs-read", r"\bos\.Open\("),
        ("argv", r"\bos\.Args\b"),
        ("exit", r"\bos\.Exit\("),
        ("parse", r"\bstrconv\.Parse\w+\("),
        ("export-mutable", r"^var (?:AllChains|ChainByID)\b"),
    ],
    "py": [
        ("exec", r"\bsubprocess\.\w+\("),
        ("fs-write", r"\.write_text\("),
        ("fs-read", r"\.read_text\("),
        ("fs-temp", r"\btempfile\.\w+\("),
        ("parse", r"\bjson\.loads\("),
        ("exit", r"\bsys\.exit\("),
    ],
}

# ---------------------------------------------------------------------------
# Lexers: replace comments and string contents with spaces, keep line structure
# ---------------------------------------------------------------------------


def _blank(buf: list[str], start: int, end: int) -> None:
    for k in range(start, end):
        if buf[k] != "\n":
            buf[k] = " "


# After one of these words a `/` starts a regex; after any other word it divides.
REGEX_KEYWORDS = frozenset(
    "await case delete do else extends in instanceof new of return throw typeof void yield".split()
)


def blank_ts(text: str) -> str:
    """Blank comments, string literals, template literal text and regex literals."""
    buf = list(text)
    n = len(text)
    i = 0
    # Stack entries: "code" for a `${ ... }` expression inside a template, with its brace depth.
    template_depths: list[int] = []
    brace_depth = 0
    last_significant = ""

    def skip_string(pos: int, quote: str) -> int:
        j = pos + 1
        while j < n and text[j] != quote:
            if text[j] == "\\":
                j += 1
            elif text[j] == "\n":
                break
            j += 1
        _blank(buf, pos + 1, min(j, n))
        return min(j + 1, n)

    def skip_template(pos: int) -> int:
        """Blank template text from `pos` (just after a backtick or a closing `}`)."""
        nonlocal brace_depth
        j = pos
        while j < n:
            if text[j] == "\\":
                j += 2
                continue
            if text[j] == "`":
                _blank(buf, pos, j)
                return j + 1
            if text[j] == "$" and j + 1 < n and text[j + 1] == "{":
                _blank(buf, pos, j)
                template_depths.append(brace_depth)
                brace_depth += 1
                return j + 2
            j += 1
        _blank(buf, pos, n)
        return n

    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if ch == "/" and nxt == "/":
            j = text.find("\n", i)
            j = n if j == -1 else j
            _blank(buf, i, j)
            i = j
            continue
        if ch == "/" and nxt == "*":
            j = text.find("*/", i + 2)
            j = n if j == -1 else j + 2
            _blank(buf, i, j)
            i = j
            continue
        if ch in "'\"":
            i = skip_string(i, ch)
            last_significant = '"'
            continue
        if ch == "`":
            i = skip_template(i + 1)
            last_significant = '"'
            continue
        word = re.search(r"(?<![\w$.])[a-z]+\s*$", "".join(buf[max(0, i - 32) : i])) if ch == "/" else None
        after_keyword = word is not None and word.group().strip() in REGEX_KEYWORDS
        if ch == "/" and (after_keyword or last_significant == "" or last_significant in "(,=:[!&|?{};"):
            # Regex literal: runs to the next unescaped `/` outside a character class.
            j = i + 1
            in_class = False
            while j < n and text[j] != "\n":
                if text[j] == "\\":
                    j += 2
                    continue
                if text[j] == "[":
                    in_class = True
                elif text[j] == "]":
                    in_class = False
                elif text[j] == "/" and not in_class:
                    break
                j += 1
            _blank(buf, i + 1, min(j, n))
            i = min(j + 1, n)
            last_significant = '"'
            continue
        if ch == "{":
            brace_depth += 1
        elif ch == "}":
            brace_depth -= 1
            if template_depths and template_depths[-1] == brace_depth:
                template_depths.pop()
                i = skip_template(i + 1)
                last_significant = '"'
                continue
        if not ch.isspace():
            last_significant = ch
        i += 1
    return "".join(buf)


def blank_c_like(text: str, raw_backtick: bool, block_comments: bool, zig_multiline: bool) -> str:
    """Blank comments and literals for Zig and Go."""
    buf = list(text)
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if ch == "/" and nxt == "/":
            j = text.find("\n", i)
            j = n if j == -1 else j
            _blank(buf, i, j)
            i = j
        elif block_comments and ch == "/" and nxt == "*":
            j = text.find("*/", i + 2)
            j = n if j == -1 else j + 2
            _blank(buf, i, j)
            i = j
        elif zig_multiline and ch == "\\" and nxt == "\\":
            j = text.find("\n", i)
            j = n if j == -1 else j
            _blank(buf, i, j)
            i = j
        elif raw_backtick and ch == "`":
            j = text.find("`", i + 1)
            j = n if j == -1 else j
            _blank(buf, i + 1, j)
            i = j + 1
        elif ch in "\"'":
            j = i + 1
            while j < n and text[j] != ch and text[j] != "\n":
                if text[j] == "\\":
                    j += 1
                j += 1
            _blank(buf, i + 1, min(j, n))
            i = min(j + 1, n)
        else:
            i += 1
    return "".join(buf)


def blank_py(text: str) -> str:
    buf = list(text)
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch == "#":
            j = text.find("\n", i)
            j = n if j == -1 else j
            _blank(buf, i, j)
            i = j
        elif text.startswith('"""', i) or text.startswith("'''", i):
            quote = text[i:i + 3]
            j = text.find(quote, i + 3)
            j = n if j == -1 else j
            _blank(buf, i + 3, j)
            i = j + 3
        elif ch in "\"'":
            j = i + 1
            while j < n and text[j] != ch and text[j] != "\n":
                if text[j] == "\\":
                    j += 1
                j += 1
            _blank(buf, i + 1, min(j, n))
            i = min(j + 1, n)
        else:
            i += 1
    return "".join(buf)


def blank(text: str, lang: str) -> str:
    if lang == "ts":
        return blank_ts(text)
    if lang == "zig":
        return blank_c_like(text, raw_backtick=False, block_comments=False, zig_multiline=True)
    if lang == "go":
        return blank_c_like(text, raw_backtick=True, block_comments=True, zig_multiline=False)
    if lang == "py":
        return blank_py(text)
    raise ValueError(lang)


# ---------------------------------------------------------------------------
# Scope detection on formatter-normalized sources
# ---------------------------------------------------------------------------

SCOPE_OPEN = {
    "ts": re.compile(r"^(?:export\s+)?(?:async\s+)?function\s+(\w+)"),
    "zig": re.compile(r"^(?:pub\s+)?(?:inline\s+)?fn\s+(\w+)"),
    "go": re.compile(r"^func\s+(?:\([^)]*\)\s*)?(\w+)|^var\s+(\w+)\s*=\s*func\("),
    "py": re.compile(r"^(?:def|class)\s+(\w+)"),
}
ZIG_TEST_OPEN = re.compile(r"^test\b")


def scan_source(text: str, lang: str, region: str | None = None) -> dict[str, dict[str, int]]:
    """Return {scope: {operation: count}} for one file."""
    lines = text.split("\n")
    first = 0
    if region is not None:
        region_re = re.compile(region)
        starts = [i for i, line in enumerate(lines) if region_re.search(line)]
        if len(starts) != 1:
            raise LookupError(f"expected exactly one line matching /{region}/, found {len(starts)}")
        first = starts[0]
    code = blank("\n".join(lines[first:]), lang).split("\n")
    patterns = [(op, re.compile(rx)) for op, rx in PATTERNS[lang]]
    scopes: dict[str, dict[str, int]] = collections.defaultdict(lambda: collections.defaultdict(int))
    scope = MODULE_SCOPE
    skipping = False
    for line in code:
        if lang == "py":
            if line[:1] not in ("", " ", "\t", ")", "]", "}"):
                m = SCOPE_OPEN[lang].match(line)
                scope = next(g for g in m.groups() if g) if m else MODULE_SCOPE
        elif scope == MODULE_SCOPE and not skipping:
            if lang == "zig" and ZIG_TEST_OPEN.match(line):
                skipping = True
            else:
                m = SCOPE_OPEN[lang].match(line)
                if m:
                    scope = next(g for g in m.groups() if g)
        if not skipping:
            for op, rx in patterns:
                hits = len(rx.findall(line))
                if hits:
                    scopes[scope][op] += hits
        if lang != "py" and re.match(r"^\}", line):
            scope = MODULE_SCOPE
            skipping = False
    return {s: dict(ops) for s, ops in scopes.items() if ops}


def format_signature(counts: dict[str, int]) -> str:
    return ", ".join(f"{op}:{counts[op]}" for op in sorted(counts))


def scan_repo(repo: pathlib.Path) -> dict[tuple[str, str], dict[str, int]]:
    inventory: dict[tuple[str, str], dict[str, int]] = {}
    for rel, cfg in SCAN_FILES.items():
        text = (repo / rel).read_text(encoding="utf-8")
        for scope, ops in scan_source(text, cfg["lang"], cfg.get("region")).items():
            inventory[(rel, scope)] = ops
    return inventory


def unlisted_production_files(repo: pathlib.Path) -> list[str]:
    found: set[str] = set()
    for pattern in PRODUCTION_GLOBS:
        for path in repo.glob(pattern):
            if path.is_file() and path.suffix in (".ts", ".js", ".zig", ".go", ".py"):
                found.add(path.relative_to(repo).as_posix())
    return sorted(found - set(SCAN_FILES) - set(EXCLUDED_FILES))


# ---------------------------------------------------------------------------
# SAFETY.md registry
# ---------------------------------------------------------------------------


def extract_section(text: str, start: str, end: str) -> str | None:
    i = text.find(start)
    j = text.find(end)
    if i == -1 or j == -1 or j < i:
        return None
    return text[i + len(start):j]


def parse_rows(section: str) -> list[list[str]]:
    rows: list[list[str]] = []
    for line in section.split("\n"):
        line = line.strip()
        if not line.startswith("|"):
            continue
        cells = [cell.strip() for cell in re.split(r"(?<!\\)\|", line.strip("|"))]
        if len(cells) < 5 or set(cells[0]) <= set("-: ") or cells[0].lower() == "file":
            continue
        rows.append(cells)
    return rows


def unquote(cell: str) -> str:
    return cell.strip().strip("`").strip()


def argument_problem(argument: str) -> str | None:
    plain = re.sub(r"\s+", " ", argument).strip()
    if len(plain) < MIN_ARGUMENT_CHARS:
        return f"safety argument is too short ({len(plain)} < {MIN_ARGUMENT_CHARS} chars)"
    if re.search(r"\b(?:TODO|TBD|FIXME|XXX|placeholder|lorem)\b", plain, re.IGNORECASE):
        return "safety argument contains a placeholder"
    return None


def cited_paths(evidence: str) -> list[str]:
    paths = re.findall(r"\]\(([^)#\s]+)(?:#[^)]*)?\)", evidence)
    paths += [p for p in re.findall(r"`([^`]+)`", evidence) if "/" in p or "." in p]
    return [p for p in paths if not p.startswith(("http://", "https://"))]


def check(repo: pathlib.Path, safety_md: pathlib.Path) -> tuple[list[str], dict[str, int]]:
    errors: list[str] = []
    stats: dict[str, int] = collections.defaultdict(int)
    for rel in unlisted_production_files(repo):
        errors.append(f"{rel}: production file is neither scanned nor excluded; add it to SCAN_FILES or EXCLUDED_FILES")
    for rel in list(SCAN_FILES) + list(EXCLUDED_FILES):
        if not (repo / rel).is_file():
            errors.append(f"{rel}: listed in the linter but missing on disk")
    if errors:
        return errors, stats
    try:
        inventory = scan_repo(repo)
    except LookupError as exc:
        return [f"scan failed: {exc}"], stats
    stats["files"] = len(SCAN_FILES)
    stats["files_with_operations"] = len({rel for rel, _ in inventory})
    stats["scopes"] = len(inventory)
    counts: collections.Counter[str] = collections.Counter()
    for ops in inventory.values():
        counts.update(ops)
    stats["operations"] = sum(counts.values())
    for op, count in counts.items():
        stats["op_" + op] = count

    if not safety_md.is_file():
        return [f"{safety_md.name} is missing"], stats
    text = safety_md.read_text(encoding="utf-8")
    section = extract_section(text, REGISTRY_START, REGISTRY_END)
    if section is None:
        return [f"{safety_md.name}: registry markers {REGISTRY_START} / {REGISTRY_END} not found"], stats

    seen: set[tuple[str, str]] = set()
    for cells in parse_rows(section):
        rel, scope, signature, evidence, argument = unquote(cells[0]), unquote(cells[1]), unquote(cells[2]), cells[3], cells[4]
        scope = scope.replace("\\<", "<").replace("\\>", ">")
        key = (rel, scope)
        label = f"{rel} :: {scope}"
        if key in seen:
            errors.append(f"{label}: duplicate registry row")
            continue
        seen.add(key)
        if key not in inventory:
            errors.append(f"{label}: stale registry row (scope no longer performs audited operations)")
            continue
        expected = format_signature(inventory[key])
        if signature != expected:
            errors.append(f"{label}: operation drift; registry says `{signature}`, source has `{expected}`")
        tags = re.findall(r"\[([A-Z]+)\]", evidence)
        unknown = sorted(set(tags) - set(TIERS))
        if unknown:
            errors.append(f"{label}: unknown proof tier(s) {unknown}")
        if not set(tags) & set(TIERS):
            errors.append(f"{label}: no proof tier tag; cite at least one of {list(TIERS)}")
        if set(tags) & {"TEST", "FV", "FUZZ"}:
            stats["evidenced"] += 1
        for tier in TIERS:
            if tier in tags:
                stats[f"tier_{tier}"] += 1
        for path in cited_paths(evidence):
            if not (repo / path).exists():
                errors.append(f"{label}: cited artifact `{path}` does not exist")
        problem = argument_problem(argument)
        if problem:
            errors.append(f"{label}: {problem}")
        else:
            stats["arguments"] += 1
    for key in sorted(set(inventory) - seen):
        errors.append(f"{key[0]} :: {key[1]}: unaudited scope with operations `{format_signature(inventory[key])}`; add a registry row")
    stats["rows"] = len(seen)
    errors.extend(summary_errors(text, stats, counts))
    return errors, stats


def emit_table(repo: pathlib.Path, safety_md: pathlib.Path) -> str:
    """Registry rows for the current scan, reusing evidence and arguments already written."""
    existing: dict[tuple[str, str], tuple[str, str]] = {}
    if safety_md.is_file():
        section = extract_section(safety_md.read_text(encoding="utf-8"), REGISTRY_START, REGISTRY_END)
        for cells in parse_rows(section or ""):
            scope = unquote(cells[1]).replace("\\<", "<").replace("\\>", ">")
            existing[(unquote(cells[0]), scope)] = (cells[3], cells[4])
    out = ["| File | Scope | Operations | Proof tiers and evidence | Safety argument |", "| --- | --- | --- | --- | --- |"]
    for (rel, scope), ops in sorted(scan_repo(repo).items()):
        evidence, argument = existing.get((rel, scope), ("", ""))
        out.append(f"| `{rel}` | `{scope}` | `{format_signature(ops)}` | {evidence} | {argument} |")
    return "\n".join(out)


# ---------------------------------------------------------------------------
# Embedded regression tests
# ---------------------------------------------------------------------------


class SelfTest(unittest.TestCase):
    def test_ts_blanks_strings_comments_templates_and_regex(self) -> None:
        source = (
            'const a = "fetch(1)"; // Bun.write(x)\n'
            "/* eval(1) */ const b = `rm(${fetch(u)}) Bun.write(` + 'eval(';\n"
            'const c = value.replace(/["\\\\]fetch\\(/g, "x");\n'
            "fetch(real);\n"
        )
        ops = scan_source(source, "ts")[MODULE_SCOPE]
        self.assertEqual(ops, {"net": 2})

    def test_ts_regex_after_a_keyword_does_not_hide_the_rest_of_the_line(self) -> None:
        for before in ("return ", "return", "typeof ", "case "):
            blanked = blank_ts(f"{before}/['\"]/.test(s) && load(s as Chain); // '\n")
            self.assertIn("load(s as Chain)", blanked, before)
        # After a value or a property, the same character divides.
        self.assertIn("load(b / c)", blank_ts("x = total / 2 + load(b / c);\n"))
        self.assertIn("load(b / c)", blank_ts("x = o.return / 2 + load(b / c);\n"))

    def test_ts_scopes_casts_and_throws(self) -> None:
        source = (
            "export function validate(value: unknown): Chain {\n"
            "  const chain = record(value) as Chain;\n"
            '  if (!chain.name) throw new Error("x");\n'
            "  return items[0]! as const;\n"
            "}\n"
            'import * as chains from "./x";\n'
            "await Bun.write(path, text);\n"
        )
        scan = scan_source(source, "ts")
        self.assertEqual(scan["validate"], {"cast": 1, "nonnull": 1, "throw": 1})
        self.assertEqual(scan[MODULE_SCOPE], {"cast": 1, "fs-write": 1})

    def test_zig_skips_tests_and_tracks_unwraps(self) -> None:
        source = (
            "pub fn getChainById(id: u64) ?Chain {\n"
            "    const chain = all_chains[middle];\n"
            "    return chain;\n"
            "}\n"
            'test "x" {\n'
            "    const c = getChainById(1).?;\n"
            "    unreachable;\n"
            "}\n"
            "pub fn main() !void {\n"
            '    std.debug.print("unreachable .? {s}\\n", .{getChainById(1).?.name});\n'
            "}\n"
        )
        scan = scan_source(source, "zig")
        self.assertEqual(scan["getChainById"], {"index": 1})
        self.assertEqual(scan["main"], {"io": 1, "unwrap": 1})
        self.assertNotIn(MODULE_SCOPE, scan)

    def test_go_scopes_alias_and_region(self) -> None:
        source = (
            'var Eth1 = Chain{Name: "&AllChains[0] panic("}\n'
            "var AllChains = []Chain{\n"
            "\tEth1,\n"
            "}\n"
            "func GetChainByID(id uint64) *Chain {\n"
            "\treturn &AllChains[0]\n"
            "}\n"
            "var ChainByID = func() map[uint64]*Chain {\n"
            "\tm := make(map[uint64]*Chain)\n"
            "\treturn m\n"
            "}()\n"
        )
        scan = scan_source(source, "go", r"^var AllChains\b")
        self.assertEqual(scan[MODULE_SCOPE], {"export-mutable": 1})
        self.assertEqual(scan["GetChainByID"], {"alias": 1, "index": 1})
        self.assertEqual(scan["ChainByID"], {"alloc": 1, "export-mutable": 1})

    def test_python_scopes(self) -> None:
        source = (
            '"""subprocess.run(x)"""\n'
            "def run(path):\n"
            "    # sys.exit(1)\n"
            '    return subprocess.run(["z3", "sys.exit("])\n'
            "\n"
            "sys.exit(main())\n"
        )
        scan = scan_source(source, "py")
        self.assertEqual(scan, {"run": {"exec": 1}, MODULE_SCOPE: {"exit": 1}})

    def _repo(self, tmp: pathlib.Path, registry_rows: str) -> pathlib.Path:
        for rel in list(SCAN_FILES) + list(EXCLUDED_FILES):
            path = tmp / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            region = SCAN_FILES.get(rel, {}).get("region")
            marker = {
                r"^export const allChains\b": "export const allChains = [];\n",
                r"^pub const all_chains\b": "pub const all_chains = [_]Chain{};\n",
                r"^var AllChains\b": "var AllChains = []Chain{}\n",
            }.get(region or "", "")
            path.write_text(marker, encoding="utf-8")
        (tmp / "scripts/update-chainlist.ts").write_text("const response = await fetch(url);\n", encoding="utf-8")
        (tmp / "tests").mkdir()
        (tmp / "tests/unit.test.ts").write_text("", encoding="utf-8")
        safety = tmp / "SAFETY.md"
        summary = metrics(dict(files=len(SCAN_FILES), files_with_operations=4, scopes=4, operations=4,
                               tier_TEST=1, evidenced=1, arguments=4))
        header = "## Summary\n" + "".join(f"| {label} | {value} |\n" for label, value in summary.items())
        header += "## Operation totals\n| `net` | 1 |\n| `export-mutable` | 3 |\n## Registry\n"
        safety.write_text(f"{header}{REGISTRY_START}\n| File | Scope | Operations | Evidence | Argument |\n| --- | --- | --- | --- | --- |\n{registry_rows}\n{REGISTRY_END}\n", encoding="utf-8")
        return safety

    ROWS = (
        "| `scripts/update-chainlist.ts` | `<module>` | `net:1` | [TEST] `tests/unit.test.ts` | The request targets a fixed host and a validated 40-hex commit SHA with a timeout. |\n"
        "| `src/chains.ts` | `<module>` | `export-mutable:1` | [ARG] | The exported array is documented as read-only and is never mutated by this package. |\n"
        "| `src/chains.js` | `<module>` | `export-mutable:1` | [ARG] | The exported array is documented as read-only and is never mutated by this package. |\n"
        "| `src/chains.go` | `<module>` | `export-mutable:1` | [ARG] | The exported slice is documented as read-only and is never mutated by this package. |"
    )

    def _check(self, rows: str, mutate=None) -> list[str]:
        with tempfile.TemporaryDirectory() as scratch:
            tmp = pathlib.Path(scratch)
            safety = self._repo(tmp, rows)
            if mutate:
                mutate(tmp)
            return check(tmp, safety)[0]

    def test_clean_registry_passes(self) -> None:
        self.assertEqual(self._check(self.ROWS), [])

    def test_incorrect_summary_fails(self) -> None:
        def mutate(tmp: pathlib.Path) -> None:
            path = tmp / "SAFETY.md"
            text = path.read_text(encoding="utf-8").replace("Tracked operations | 4", "Tracked operations | 6")
            path.write_text(text.replace("`net` | 1", "`net` | 2"), encoding="utf-8")
        errors = self._check(self.ROWS, mutate)
        self.assertTrue(any("Summary: Tracked operations" in e for e in errors), errors)
        self.assertTrue(any("Operation totals: `net`" in e for e in errors), errors)

    def test_new_operation_is_drift(self) -> None:
        def mutate(tmp: pathlib.Path) -> None:
            (tmp / "scripts/update-chainlist.ts").write_text("const a = await fetch(url);\nconst b = await fetch(other);\n", encoding="utf-8")
        errors = self._check(self.ROWS, mutate)
        self.assertTrue(any("operation drift" in e and "net:2" in e for e in errors), errors)

    def test_new_scope_is_unaudited(self) -> None:
        def mutate(tmp: pathlib.Path) -> None:
            (tmp / "index.ts").write_text("export function leak() {\n  eval(code);\n}\n", encoding="utf-8")
        errors = self._check(self.ROWS, mutate)
        self.assertTrue(any("index.ts :: leak: unaudited scope" in e and "dynamic-code:1" in e for e in errors), errors)

    def test_stale_duplicate_and_weak_rows_fail(self) -> None:
        rows = self.ROWS + "\n| `index.ts` | `gone` | `net:1` | [TEST] `tests/unit.test.ts` | This scope used to fetch data and no longer exists in the source. |"
        self.assertTrue(any("stale registry row" in e for e in self._check(rows)))
        rows = self.ROWS + "\n" + self.ROWS.split("\n")[0]
        self.assertTrue(any("duplicate registry row" in e for e in self._check(rows)))
        rows = self.ROWS.replace("The request targets a fixed host and a validated 40-hex commit SHA with a timeout.", "TODO explain")
        self.assertTrue(any("safety argument" in e for e in self._check(rows)))
        rows = self.ROWS.replace("`tests/unit.test.ts`", "`tests/missing.test.ts`")
        self.assertTrue(any("does not exist" in e for e in self._check(rows)))
        rows = self.ROWS.replace("[TEST] `tests/unit.test.ts`", "`tests/unit.test.ts`")
        self.assertTrue(any("no proof tier tag" in e for e in self._check(rows)))
        rows = self.ROWS.replace("[TEST]", "[PROVEN]")
        self.assertTrue(any("unknown proof tier" in e for e in self._check(rows)))

    def test_unlisted_production_file_fails(self) -> None:
        def mutate(tmp: pathlib.Path) -> None:
            (tmp / "scripts/new-tool.ts").write_text("await fetch(url);\n", encoding="utf-8")
        errors = self._check(self.ROWS, mutate)
        self.assertTrue(any("scripts/new-tool.ts: production file is neither scanned nor excluded" in e for e in errors), errors)

    def test_missing_registry_fails(self) -> None:
        with tempfile.TemporaryDirectory() as scratch:
            tmp = pathlib.Path(scratch)
            safety = self._repo(tmp, self.ROWS)
            safety.write_text("# no markers\n", encoding="utf-8")
            self.assertTrue(any("registry markers" in e for e in check(tmp, safety)[0]))
            safety.unlink()
            self.assertTrue(any("is missing" in e for e in check(tmp, safety)[0]))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--safety-md", default="SAFETY.md", help="path to SAFETY.md relative to the repository root")
    ap.add_argument("--stats", action="store_true", help="print coverage and proof-tier statistics")
    ap.add_argument("--dump-json", action="store_true", help="dump the scanned inventory as JSON and exit 0")
    ap.add_argument("--emit-table", action="store_true", help="print registry rows for the current scan and exit 0")
    ap.add_argument("--self-test", action="store_true", help="run embedded regression tests")
    args = ap.parse_args()

    if args.self_test:
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(SelfTest)
        result = unittest.TextTestRunner(verbosity=1).run(suite)
        return 0 if result.wasSuccessful() else 1

    safety_md = REPO_ROOT / args.safety_md
    if args.dump_json:
        inventory = scan_repo(REPO_ROOT)
        print(json.dumps([{"file": rel, "scope": scope, "operations": ops} for (rel, scope), ops in sorted(inventory.items())], indent=2))
        return 0
    if args.emit_table:
        print(emit_table(REPO_ROOT, safety_md))
        return 0

    errors, stats = check(REPO_ROOT, safety_md)
    if args.stats or not errors:
        rows = stats.get("rows", 0)
        print(f"safety audit: {stats.get('files', 0)} production files scanned ({stats.get('files_with_operations', 0)} with audited operations), "
              f"{stats.get('scopes', 0)} scopes, {stats.get('operations', 0)} operations, {rows} registry rows")
        print("proof tiers: " + ", ".join(f"[{tier}] {stats.get('tier_' + tier, 0)}/{rows}" for tier in TIERS))
        if args.stats:
            print("operations: " + format_signature({k[3:]: v for k, v in stats.items() if k.startswith("op_")}))
    if errors:
        for error in errors:
            print(f"FAIL: {error}")
        print(f"\n{len(errors)} safety audit error(s)")
        return 1
    print("OK: SAFETY.md matches the source with 0 drift")
    return 0


if __name__ == "__main__":
    sys.exit(main())
