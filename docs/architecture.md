# Architecture

`@tevm/chains` compiles EVM chain metadata from multiple upstream registries into deterministic, zero-network, read-only constants for **TypeScript**, **Zig**, and **Go**.

## Data Sources and Merge Precedence

All generated sources derive strictly from three checked-in JSON snapshots in `data/`, making builds, tests, and verification completely offline and reproducible:

1. **`data/compatibility.json`** _(lowest precedence, preserved forever)_
   - Retains chains removed upstream since initial publication so downstream imports never break.
   - Maps deprecated `shortName` slugs (`shortNames` table) to canonical chain IDs so renamed constants remain exported as backwards-compatible aliases.
2. **`data/ethereum-lists.json`** _(base canonical registry)_
   - Pinned snapshot of [`ethereum-lists/chains`](https://github.com/ethereum-lists/chains) validated via `normalizeEthereumListsEntry`.
   - Strips all RPC URLs containing `${` API-key placeholders before writing the snapshot.
3. **`data/chainlist.json`** _(highest precedence overlay)_
   - Pinned snapshot of [`DefiLlama/chainlist`](https://github.com/DefiLlama/chainlist) `constants/additionalChainRegistry` parsed via a TypeScript AST literal evaluator (`readRegistryEntry`) without `eval` or dynamic code execution.
   - Overlays `ethereum-lists/chains` on shared chain IDs (e.g. HyperEVM `999`, Monad `143`, MegaETH `4326`).

```text
data/compatibility.json ──┐
data/ethereum-lists.json ─┼─▶ Map<chainId, ChainData> (later layer wins)
data/chainlist.json ──────┘              │
                                         ▼
                        sort ascending by chainId (strictly increasing)
                                         │
          ┌──────────────────────────────┼──────────────────────────────┐
          ▼                              ▼                              ▼
    src/chains.ts                  src/chains.zig                 src/chains.go
    src/chains.js                  (zig fmt --stdin)              (gofmt)
    src/chains.d.ts
    (tsc build emit)
```

## Backwards-Compatibility Aliases

Public identifiers are never deleted or renamed across releases:

- Each chain generates a primary constant derived from `(shortName || name, chainId)` (e.g., `CHAIN_ID_ETH1` / `eth1` in TS, `CHAIN_ID_ETH_1` / `eth_1` in Zig, `ChainIDETH1` / `Eth1` in Go).
- Every entry in `data/compatibility.json`'s `shortNames` map where `oldName !== chain.shortName` emits an alias constant pointing directly to the canonical constant (e.g., `zeroInterop33002 = zeroEvm33002`, `cross612055 = one612055`) across all three languages.
- `scripts/generate.ts` fails fast if any compatibility alias references a missing chain ID.

## Lookup Complexity and Language Parity

All three targets store chains in strictly ascending `chainId` order (`allChains` / `all_chains` / `AllChains`) with zero duplicate IDs:

| Target         | Entry Point                          | Data Structure                                                         | Time Complexity         | Invalid / Missing Return | RPC Filtering                      |
| -------------- | ------------------------------------ | ---------------------------------------------------------------------- | ----------------------- | ------------------------ | ---------------------------------- |
| **TypeScript** | `getChainById(id)`                   | `chainById` hash map + `Number.isSafeInteger(id) && id > 0` guard      | **O(1)**                | `undefined`              | All non-template schemes preserved |
| **Zig**        | `getChainById(id)`                   | Half-open `[low, high)` binary search on comptime `all_chains`         | **O(log n)**            | `null`                   | `http://` and `https://` only      |
| **Go**         | `GetChainByID(id)` / `ChainByID[id]` | Half-open `[low, high)` binary search on `AllChains` + `ChainByID` map | **O(log n)** / **O(1)** | `nil`                    | `http://` and `https://` only      |

## Generator Pipeline (`scripts/`)

1. **Snapshot ingestion** (`scripts/update-ethereum-lists.ts`, `scripts/update-chainlist.ts`, `scripts/chainlist.ts`):
   - `readRegistryEntry` parses DefiLlama `.js` modules via the TypeScript compiler AST and accepts only pure data literals (rejecting executable expressions, extra statements, and `__proto__` keys).
   - `normalizeEthereumListsEntry` defaults missing `chain` to `shortName`, unwraps structured `{ url }` RPC objects, strips any RPC containing `${`, validates schema fields, and checks filename-to-`chainId` consistency.
   - `parseSnapshot` enforces a 40-char hex commit revision, positive safe-integer `chainId`, and strictly increasing ordering.
2. **Multi-language codegen** (`scripts/generate.ts`):
   - Merges the three snapshots, sorts strictly by `chainId`, and emits TypeScript, compiled JS + `.d.ts` (via `tsc`), Zig (formatted with `zig fmt --stdin`), and Go (formatted with `gofmt`).
   - `bun run check:generated` runs the entire pipeline into a temporary directory and asserts byte-for-byte identity with checked-in `src/chains.*`.

## Verification Architecture

- **Formal Verification (`formal/ChainsFormal.lean`)**: Machine-checked Lean 4 proofs (`lake build`, `-DwarningAsError=true`, 0 `sorry`, 0 custom axioms) proving chain-ID uniqueness, lookup bijection, exact Go/Zig half-open binary-search soundness/completeness/equivalence against linear/map lookup, `${...}` template-RPC rejection soundness/completeness/idempotence, overlay merge ordering preservation, and alias resolution soundness.
- **Unit & Property Tests**: `bun run test`, `bun run test:property`, `bun run test:e2e`, `zig build test`, `go test ./...`.
- **Cross-Language Fuzzing**:
  - TypeScript: `bun run test:fuzz` (`tests/fuzz.test.ts` — 2,500+ randomized/adversarial chain IDs, 1,500+ randomized slugs, 1,500+ malformed/template RPC inputs, 500+ AST parser inputs).
  - Zig: `zig build fuzz` (`src/fuzz.zig` — `std.testing.fuzz` corpus + 25,000 adversarial `u64` probes against a linear-scan oracle).
  - Go: `go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2`.
- **Reproducible Benchmarks**:
  - TypeScript: `bun run bench` (`bench/run.ts` — warmup + sampled p50/p95/p99 ns/op & ops/sec across all 3,262 chains for hits, misses, and compatibility aliases).
  - Zig: `zig build bench` (`src/bench.zig`).
  - Go: `go test ./src -run '^$' -bench '^BenchmarkLookup$' -benchtime 200ms`.
