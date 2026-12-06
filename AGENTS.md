# AGENTS.md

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

- **Bun**: `1.4.1` (all TS scripts, tests, fuzzing, benchmarks, formatting).
- **Zig**: `0.15.2` (`zig fmt`, `zig build`, `zig build test`, `zig build fuzz`, `zig build bench`).
- **Go**: `1.23.4+` (`gofmt`, `go vet`, `go test`, Go native fuzzing & benchmarks).
- **Lean 4**: `leanprover/lean4:v4.32.0` (`formal/` formal verification proofs, `-DwarningAsError=true`, zero `sorry`, zero custom axioms).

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
test -z "$(gofmt -l src/*.go)"
go vet ./...
go build ./...

# 2. Unit, property, and e2e tests
bun run test
bun run test:property
bun run test:e2e
zig build test
zig build run
go test ./...

# 3. Cross-language fuzzing
bun run test:fuzz
zig build fuzz
go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2

# 4. Formal verification (Lean 4 — 0 sorry, 0 custom axioms)
cd formal && lake build && cd ..

# 5. Benchmarks
bun run bench
zig build bench
go test ./src -run '^$' -bench '^BenchmarkLookup$' -benchtime 200ms
```

## Editing Conventions

- Format all Markdown, JSON, YAML, and TypeScript files via Prettier (`bunx prettier --write ...`) so `bun run lint` passes cleanly.
- Format all Zig files via `zig fmt` and all Go files via `gofmt`.
- Never weaken formal proofs with `sorry` or custom `axiom` declarations.
- Preserve `.smithers/workflows/*` and `.smithers/factory.json` integrity.
