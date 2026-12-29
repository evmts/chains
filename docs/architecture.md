# Architecture

`@tevm/chains` compiles EVM chain metadata from multiple upstream registries into deterministic, zero-network, read-only constants for **TypeScript**, **Zig**, and **Go**.

## Data Sources and Merge Precedence

The three checked-in JSON snapshots in `data/` supply the records and naming decisions for offline regeneration.

1. **`data/compatibility.json`** _(lowest precedence, preserved forever)_
   - Retains chains removed upstream since initial publication so downstream imports never break.
   - Maps deprecated `shortName` slugs (`shortNames` table) to canonical chain IDs so renamed constants remain exported as backwards-compatible aliases.
2. **`data/ethereum-lists.json`** _(base canonical registry)_
   - Pinned snapshot of [`ethereum-lists/chains`](https://github.com/ethereum-lists/chains) validated via `normalizeEthereumListsEntry`.
   - Strips RPC URLs containing a raw `{` before writing the snapshot.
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
- `shortNames` accepts a single historical slug or an array per ID. For a chain previously named by its display name, preserve that display name as the slug. Aliases point to the canonical declaration. Each language emits each distinct record and ID name once. Zig also keeps RPC and explorer arrays for every record, including empty arrays.
- A slug that sanitizes to nothing uses `chain` in TypeScript and `Chain` in Go. When two declarations claim a name for the first time, the generator reads the last generated declarations to identify its owner. If neither has been published, the lower chain ID wins. Other declarations gain a suffix containing their kind and ID. The generator saves `symbolOwners` in the compatibility snapshot so subsequent runs reproduce the same names from the snapshots alone.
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
   - `normalizeEthereumListsEntry` defaults missing `chain` to `shortName`, unwraps structured `{ url }` RPC objects, strips any RPC containing a raw `{`, validates schema fields, and checks filename-to-`chainId` consistency.
   - `parseSnapshot` enforces a 40-char hex commit revision, positive safe-integer `chainId`, and strictly increasing ordering.
2. **Multi-language codegen** (`scripts/generate.ts`):
   - Checks every layer for template RPCs before merging, sorts strictly by `chainId`, and emits TypeScript, compiled JS + `.d.ts` (via `tsc`), Zig (formatted with `zig fmt --stdin`), and Go (formatted with `gofmt`).
   - `bun run check:generated` runs the entire pipeline into a temporary directory and asserts byte-for-byte identity with checked-in `src/chains.*`.

## Verification Architecture

```text
 data/*.json ──generate.ts──▶ src/chains.{ts,js,zig,go}
      │                              │
      │                              ├─ SMT registry audit: ID tables identical in all four files and the merged data
      │                              ├─ SMT registry-instance proofs: shipped table is strictly increasing, positive, safe
      │                              │      (these are the hypotheses of the Lean theorems below)
      │                              ├─ SMT source-pinned proofs: emitted lookup code is overflow-free, terminates,
      │                              │      keeps the target in its window, and agrees bit for bit between Zig and Go
      │                              └─ tests, fuzzers, benchmarks with parity gates
      │
      └─▶ Lean oracle (verified merge + verified binary search) ──▶ differential fuzzer ◀── TS, Zig, Go lookups
```

- **Lean 4 (`formal/ChainsFormal/`, 10 modules)**: `Registry`, `Lookup`, `BinarySearch`, `TemplateRpc`, `Merge`, `Alias`, `TsGuard`, `Parity`, `Witness`, `Audit`. `lake build` runs with `-DwarningAsError=true`; `Audit.lean` fails the build on any `sorryAx` or non-standard axiom dependency and on a missing headline theorem. The headline theorem `registry_cross_language_parity` states that for any three validated layers the TypeScript entry point, the Zig/Go binary search and the reference index return the same record for every unsigned chain ID.
- **SMT-LIB2 (`verify/smt/`)**: `run_smt_suite.py` generates and solves bit-precise Z3 proofs of the emitted lookup code (64-bit index arithmetic, loop-invariant preservation, Zig/Go parity) and of the JavaScript number handling (the guard, `assertUint`, the sort comparator and `parseSnapshot` ordering in IEEE-754 binary64). `model_pins.json` hashes every modeled source span; drift fails closed. `--self-test` mutates pins, sources, theorems and tables and requires each mutation to fail.
- **Differential oracle (`formal/ChainsOracle.lean`, `tests/differential.ts`)**: the Lean model is compiled to an executable and compared with TypeScript, Zig (`src/lookup_cli.zig`) and Go (`cmd/chains-lookup`) on one seeded query stream.
- **Safety audit (`SAFETY.md`, `scripts/check-safety-audit.py`)**: every network, filesystem, subprocess, parsing, cast, index and mutable-export boundary is registered with evidence and an argument; the linter fails on any drift between the registry and the sources.
- [Generation tests](../tests/generation.test.ts) rebuild the registry from fixtures and check that historical symbols still work after an overlay changes. [Lookup properties](../tests/property.test.ts) check every generated chain against the index, then exercise neighboring IDs and invalid inputs.
- **Unit & Property Tests**: `bun run test`, `bun run test:property`, `bun run test:e2e`, `zig build test`, `go test ./...`.
- **Cross-Language Fuzzing**:
  - TypeScript: `bun run test:fuzz` (`tests/fuzz.test.ts`: randomized and adversarial chain IDs, slugs, malformed and template RPC inputs, AST parser inputs).
  - Zig: `zig build fuzz` (`src/fuzz.zig`: `std.testing.fuzz` corpus and 25,000 adversarial `u64` probes against a linear-scan oracle).
  - Go: `go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2`.
  - All three plus Lean: `bun run test:differential`.
- **Benchmarks with parity gates**:
  - TypeScript: `bun run bench` (`bench/run.ts`: four-path parity gate, first timed pass over the same IDs, interleaved warm samples with min/p50/p95/p99/IQR, registry-size scaling table with the binary-search probe bound).
  - Zig: `zig build bench` (`src/bench.zig`: linear-scan parity gate, interleaved hit and miss batches, with the benchmark and the `chains` module both compiled in `ReleaseFast`).
  - Go: `go test ./src -run '^$' -bench '^BenchmarkLookup$' -benchtime 200ms`. Both `BenchmarkLookup` and `TestLookupParityGate` call `requireLookupParity` before timing or reporting success.
- **Continuous metrics**: `.agents/uphill/uphill.yaml` defines the Uphill metrics; `.github/workflows/uphill.yml` compares each run with `.agents/uphill/uphill.baseline.yaml`.
