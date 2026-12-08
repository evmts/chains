---
description: Code generation project for blockchain chain constants. Uses Bun for TypeScript, plus Zig and Go.
globs: "*.ts, *.tsx, *.zig, *.js, *.jsx, *.go, package.json, build.zig, build.zig.zon"
alwaysApply: true
---

# Chains - Blockchain Constants Library

This project generates blockchain network constants from [ethereum-lists/chains](https://github.com/ethereum-lists/chains) and the [DefiLlama/chainlist](https://github.com/DefiLlama/chainlist) additional registry for TypeScript, Zig, and Go.

## Core Principles

1. **Use Bun for TypeScript** - All TypeScript tooling and scripts run with Bun (`bun`, `bun test`, `bun run`, `bun install`)
2. **Code Generation** - Chain constants (`src/chains.*`) are generated, never manually edited
3. **Language Parity** - Maintain chain data and lookup parity across TypeScript (`O(1)` map lookup), Zig (`O(log n)` binary search), and Go (`O(log n)` binary search + map index)
4. **Backwards Compatibility** - Never drop or rename previously exported chain identifiers; preserve removed entries and old `shortName` aliases in `data/compatibility.json`

## Working with This Project

### Chain Data

- `data/ethereum-lists.json` holds the pinned `ethereum-lists/chains` registry snapshot (canonical EVM chains, with `${...}` template RPCs stripped).
- `data/chainlist.json` holds the pinned DefiLlama Chainlist additional registry snapshot (overlays `ethereum-lists/chains` on shared chain IDs such as HyperEVM `999`, Monad `143`, and MegaETH `4326`).
- `data/compatibility.json` records historical rows and short-name aliases for public exports.
- `bun run update-ethereum-lists <full-upstream-commit-sha>` downloads and validates `ethereum-lists/chains` static data.
- `bun run update-chainlist <full-upstream-commit-sha>` downloads and validates DefiLlama Chainlist static data.
- `bun run generate` produces `src/chains.ts`, `src/chains.js`, `src/chains.d.ts`, `src/chains.zig`, and `src/chains.go`. Edit the generator or input data to change these outputs.
- `bun run check:generated` verifies the outputs without writing them.

### Build and Test

- Bun: `bun run lint`, `bun run typecheck`, `bun run check:generated`, `bun run build`, `bun run test`, `bun run test:property`, `bun run test:fuzz`, `bun run test:skill`, `bun run test:e2e`, `bun run bench`.
- Zig: `zig fmt --check build.zig build.zig.zon src/*.zig`, `zig build`, `zig build test`, `zig build fuzz`, `zig build run`, `zig build bench`.
- Go: `test -z "$(gofmt -l src/*.go)"`, `go vet ./...`, `go build ./...`, `go test ./...`.
- Formal verification: `cd formal && lake build` (Lean 4.35.0, zero `sorry`, zero custom axioms) and `python3 verify/smt/run_smt_suite.py --check` (Z3, source-pinned).
- Differential oracle: `bun run test:differential` (Lean model vs TypeScript vs Zig vs Go).
- Safety audit: `python3 scripts/check-safety-audit.py` (`SAFETY.md` must match the sources exactly).
- See `AGENTS.md`, `docs/architecture.md`, and `README.md` for full verification, fuzzing, and benchmark commands.
