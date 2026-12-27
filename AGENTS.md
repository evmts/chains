# AGENTS.md

Follow the [Uphill rules](.agents/uphill/rules.md), which `uphill rules --write` rewrites from each metric's description: @.agents/uphill/rules.md

Engineering guide for autonomous agents and maintainers working on `evmts/chains` (`@tevm/chains`).

## VCS & Workspace Rules

- Use **Jujutsu (`jj`)** for version control (`jj status`, `jj diff`, `jj describe`, `jj git fetch`, `jj git push`). Never invoke raw `git` commands directly.
- Keep commits atomic, scoped, and verified across all languages before pushing to `main`.

## Architecture Overview

See [docs/architecture.md](docs/architecture.md) for the complete dataflow, merge precedence, lookup complexity, and verification architecture.

- **Single source of truth**: `data/compatibility.json` (lowest precedence) overlaid by `data/ethereum-lists.json`, overlaid by `data/chainlist.json` (highest precedence).
- **Generated files (`src/chains.ts`, `src/chains.js`, `src/chains.d.ts`, `src/chains.zig`, `src/chains.go`)**: NEVER hand-edit generated files. Edit `scripts/generate.ts`, `scripts/chainlist.ts`, or `data/*.json`, then run `bun run generate` and `bun run check:generated`.
- **Backwards compatibility**: Never remove or rename previously exported chain identifiers. Preserve removed records and renamed `shortName` aliases in `data/compatibility.json`.
- **Language parity**:
  - TypeScript: `O(1)` lookup via `chainById` with `Number.isSafeInteger(id) && id > 0` guard.
  - Zig: `O(log n)` half-open `[low, high)` binary search on strictly sorted comptime `all_chains`.
  - Go: `O(log n)` half-open `[low, high)` binary search (`GetChainByID`) + `O(1)` `ChainByID` map.
- **Template RPC stripping**: `${...}` API-key placeholder RPC URLs must never enter generated snapshots.

## Toolchains

- **Bun**: `1.4.5` (all TS scripts, tests, fuzzing, benchmarks, formatting).
- **Zig**: `0.17.1` (`zig fmt`, `zig build`, `zig build test`, `zig build fuzz`, `zig build bench`).
- **Go**: `1.23.4+` (`gofmt`, `go vet`, `go test`, Go native fuzzing & benchmarks).
- **Lean 4**: `leanprover/lean4:v4.35.0` (`formal/` proofs and the `chains_oracle` executable, `-DwarningAsError=true`, zero `sorry`, zero custom axioms, enforced at build time by `formal/ChainsFormal/Audit.lean`).
- **Z3** and **Python 3** (standard library only): `verify/smt/run_smt_suite.py` and `scripts/check-safety-audit.py`.

## Verification Commands

Run the full verification matrix before committing or pushing:

```sh
# 1. Codegen parity, formatting, typecheck, build
bun install --frozen-lockfile
bun run check:generated
bun run lint
bun run typecheck
bun run build
zig fmt --check build.zig build.zig.zon src/*.zig
zig build
test -z "$(gofmt -l src/*.go cmd)"
go vet ./...
go build ./...

# 2. Unit, property, and e2e tests
bun run test # Unit, registry, snapshot, workflow and oracle diagnostics.
bun run test:property
bun run test:skill
bun run test:e2e
zig build test
zig build run
go test ./...

# 3. Cross-language fuzzing
bun run test:fuzz
zig build fuzz
go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2

# 4. Formal verification (Lean 4: 0 sorry, 0 custom axioms; SMT: source-pinned, fail-closed)
cd formal && lake build && cd ..
python3 verify/smt/run_smt_suite.py --check
python3 verify/smt/run_smt_suite.py --self-test

# 5. Differential oracle (Lean model vs TypeScript vs Zig vs Go; needs step 4's lake build)
bun run test:differential

# 6. Safety audit (SAFETY.md must match the sources with zero drift)
python3 scripts/check-safety-audit.py --self-test
python3 scripts/check-safety-audit.py --stats

# 7. Benchmarks (each starts with a zero-tolerance parity gate)
bun run bench
zig build bench
go test ./src -run '^$' -bench '^BenchmarkLookup$' -benchtime 200ms
```

## Editing Conventions

- Format all Markdown, JSON, YAML, and TypeScript files via Prettier (`bunx prettier --write ...`) so `bun run lint` passes cleanly.
- Format all Zig files via `zig fmt` and all Go files via `gofmt`.
- Never weaken formal proofs with `sorry`, `admit`, `native_decide`, or custom `axiom` declarations.
- **SMT pins**: a change to any lookup emitter in `scripts/generate.ts`, to the generated lookup functions, or to the validators in `scripts/chainlist.ts` fails `verify/smt/run_smt_suite.py` until you re-review the SMT model of that function and run `python3 verify/smt/run_smt_suite.py --update-pins` (which also rewrites `verify/smt/proofs/`). A snapshot refresh alone does not move a pin; the registry-instance proofs are regenerated from `src/chains.*` on every run.
- **Safety audit**: a change that adds or removes a network, filesystem, subprocess, parsing, cast, index, or `throw` operation in a production file fails `scripts/check-safety-audit.py` until the matching row in `SAFETY.md` is updated. Run `python3 scripts/check-safety-audit.py --emit-table` for the current rows. New production files go in `SCAN_FILES` or `EXCLUDED_FILES` in the linter.
- **Uphill**: `uphill` scores the metrics in `.agents/uphill/uphill.yaml` against `.agents/uphill/uphill.baseline.yaml`; `uphill --update` accepts new baselines and `uphill rules --write` regenerates `.agents/uphill/rules.md`.
- **Agent skill**: `skills/tevm-chains/SKILL.md` is the public skill that `npx skills add evmts/chains` installs and the npm package ships. `bun run test:skill` runs its TypeScript examples against the exported entry point and checks every constant it names in `src/chains.ts`, `src/chains.zig` and `src/chains.go`. Update the skill when a lookup entry point, a naming rule or a language difference changes.
- Preserve `.smithers/workflows/*` and `.smithers/factory.json` integrity.
