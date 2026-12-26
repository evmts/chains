"""Compare both published summary tables with the safety scan."""

from __future__ import annotations

import re


def metrics(stats: dict[str, int]) -> dict[str, str]:
    scopes = stats["scopes"]
    return {
        "Production files scanned": f'{stats["files"]} ({stats["files_with_operations"]} with audited operations)',
        "Audited `(file, scope)` entries": str(scopes),
        "Tracked operations": str(stats["operations"]),
        "Scopes with a formal proof (`[FV]`)": f'{stats.get("tier_FV", 0)} / {scopes}',
        "Scopes with a fuzzer (`[FUZZ]`)": f'{stats.get("tier_FUZZ", 0)} / {scopes}',
        "Scopes with a deterministic test (`[TEST]`)": f'{stats.get("tier_TEST", 0)} / {scopes}',
        "Scopes with evidence beyond an argument (`[FV]`/`[FUZZ]`/`[TEST]`)": f'{stats.get("evidenced", 0)} / {scopes}',
        "Scopes with a written safety argument": f'{stats.get("arguments", 0)} / {scopes}',
    }


def summary_errors(text: str, stats: dict[str, int], counts: dict[str, int]) -> list[str]:
    errors = []
    for heading, expected in [
        ("Summary", metrics(stats)),
        ("Operation totals", {f"`{op}`": str(count) for op, count in counts.items()}),
    ]:
        section = text.partition("## " + heading + "\n")[2].partition("\n## ")[0]
        rows = re.findall(r"^\| *([^|\n]+)\| *([^|\n]+)\| *$", section, re.M)
        actual = {}
        for label, value in rows:
            label = label.strip()
            if label in ("Metric", "Operation", "Defects found and fixed by this audit") or not label.strip("-: "):
                continue
            if label in actual:
                errors.append(f"{heading}: duplicate {label}")
            actual[label] = value.strip()
        for label in sorted(set(expected) | set(actual)):
            if actual.get(label) != expected.get(label):
                errors.append(f"{heading}: {label} says {actual.get(label)}, expected {expected.get(label)}")
    return errors
