# Rules

Uphill writes these rules from each metric's `description`. Write code that meets them. `uphill` scores each metric against its target, and `uphill --compare HEAD --compact` lists what a change made worse.

## Verification

Lean 4 proofs, SMT-LIB2 proofs, and source pins for the registry and lookup invariants.

- Never commit `sorry`, `admit`, `native_decide`, or `axiom` declarations in formal/**/*.lean; close every proof.
- Add Lean 4 theorems in formal/ChainsFormal/ for registry, lookup, merge, and parity invariants. At least 60.
- Add bit-precise SMT-LIB2 proofs in verify/smt/run_smt_suite.py for generated lookup code and validators. At least 12.
- Pin every source span an SMT theorem models in verify/smt/model_pins.json so drift fails CI. At least 12.
- Keep verify/smt/model_pins.json and verify/smt/proofs/ in sync with the sources; re-review the model, then run --update-pins.

## Safety Audit

SAFETY.md coverage of every network, filesystem, subprocess, parsing, cast, and mutable-export boundary.

- Keep SAFETY.md in exact sync with the sources; every new boundary needs a registry row with evidence and an argument.
- Back every audited scope in SAFETY.md with a [FV], [FUZZ], or [TEST] artifact instead of an argument alone. At least 90.
- Never let a `${...}` template RPC URL into data/*.json; strip it during snapshot ingestion.
- Never use eval, new Function, or dynamic import() in index.ts or scripts/*.ts; parse upstream data as literals.

## Testing & Fuzzing

Test, fuzz, and benchmark coverage across TypeScript, Zig, and Go.

- Add focused bun tests under tests/ for every validator, normalizer, and lookup behavior. At least 14.
- Add fuzz targets for new parsing or lookup code in tests/fuzz.test.ts, src/fuzz.zig, src/chains_test.go, or tests/differential.ts. At least 8.
- Keep a zero-tolerance parity gate in every lookup benchmark (bench/run.ts, src/bench.zig, src/chains_test.go).

## Footprint

Size of hand-written sources, so the generator and validators stay reviewable.

- Keep hand-written sources focused; split a script that grows past 700 lines. At most 700.

## Documentation

Link integrity of root Markdown files and docs/.

- Fix broken relative links in root Markdown files and docs/**/*.md.
