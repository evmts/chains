# chains

[![CI](https://github.com/evmts/chains/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/chains/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Formal Verification: Lean 4](<https://img.shields.io/badge/Formal-Lean%204%20(0%20sorry)-brightgreen.svg>)](formal/ChainsFormal.lean)

Chain IDs, RPC URLs, native currencies and explorers from [ethereum-lists/chains](https://github.com/ethereum-lists/chains) overlaid with the [DefiLlama Chainlist additional registry](https://github.com/DefiLlama/chainlist/tree/main/constants/additionalChainRegistry), available as TypeScript, Zig and Go constants. Lookups use local data and do not contact RPC endpoints.

See [docs/architecture.md](docs/architecture.md) for the data pipeline, merge precedence, backwards-compatibility aliases, and lookup guarantees, and [AGENTS.md](AGENTS.md) for maintainer/agent conventions.

## TypeScript and JavaScript

```sh
bun add @tevm/chains
```

```ts
import {
  CHAIN_ID_BASE8453,
  CHAIN_ID_ETH1,
  CHAIN_ID_FLR14,
  allChains,
  chainById,
  getChainById,
} from "@tevm/chains";

const ethereum = getChainById(CHAIN_ID_ETH1);
console.log(ethereum?.nativeCurrency.symbol); // ETH
console.log(chainById[CHAIN_ID_BASE8453]?.name); // Base
console.log(getChainById(CHAIN_ID_FLR14)?.name); // Flare Mainnet
console.log(allChains.length);
```

`getChainById` performs an `O(1)` lookup in `chainById` and returns `undefined` for unknown or invalid IDs. The package ships ESM and TypeScript declarations.

## Zig

Use Zig 0.15.1 or 0.15.2. From a Zig project, fetch a pinned commit from this repository:

```sh
zig fetch --save=chains https://github.com/evmts/chains/archive/<commit-sha>.tar.gz
```

Add the dependency in your `build.zig`:

```zig
const chains_dep = b.dependency("chains", .{ .target = target, .optimize = optimize });
exe.root_module.addImport("chains", chains_dep.module("chains"));
```

```zig
const chains = @import("chains");
const ethereum = chains.getChainById(chains.chains.CHAIN_ID_ETH_1);
const flare = chains.getChainById(chains.chains.CHAIN_ID_FLR_14);
```

`getChainById` uses `O(log n)` binary search and returns `null` for an unknown ID. `chains.all_chains` holds the full registry in chain ID order.

## Go

Use Go 1.23.4 or newer. Install a tagged release or use `@main` for the current `main` snapshot:

```sh
go get github.com/evmts/chains/src@main
```

```go
import "github.com/evmts/chains/src"

ethereum := chains.GetChainByID(chains.ChainIDETH1)
flare := chains.GetChainByID(chains.ChainIDFLR14)
```

`GetChainByID` uses `O(log n)` binary search and returns `nil` for an unknown ID. `AllChains` is the ordered registry and `ChainByID` is its ID index.

## Data sources and compatibility

[data/ethereum-lists.json](data/ethereum-lists.json) records the pinned `ethereum-lists/chains` commit and base registry snapshot (with `${...}` API-key template RPC URLs stripped). [data/chainlist.json](data/chainlist.json) records the pinned DefiLlama Chainlist commit and additional registry snapshot, which overlays `ethereum-lists/chains` on shared chain IDs (such as HyperEVM `999`, Monad `143`, and MegaETH `4326`). [data/compatibility.json](data/compatibility.json) retains records removed since the first release and aliases for renamed constants. Upstream licenses are included in [LICENSE.ethereum-lists](LICENSE.ethereum-lists) and [LICENSE.chainlist](LICENSE.chainlist); this repository is licensed under [LICENSE](LICENSE).

TypeScript preserves upstream metadata and all non-template RPC URL schemes. Zig and Go expose HTTP and HTTPS RPC URLs and use the chain ID when upstream omits the network ID. The snapshot uses `shortName` when upstream omits `chain` and reads `url` from structured RPC entries. Treat all exported chain records and collections as read-only.

## Development

Install Bun 1.4.1, Zig 0.15.2 and Go 1.23.4. CI uses these versions. The checked-in snapshots make ordinary builds and generation independent of the upstream repositories.

```sh
bun install --frozen-lockfile
bun run lint
bun run typecheck
bun run check:generated
bun run build
zig build
zig fmt --check build.zig build.zig.zon src/*.zig
go build ./...
go vet ./...
```

```sh
bun run test
bun run test:property
bun run test:fuzz
zig build test
zig build fuzz
go test ./...
go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2
bun run test:e2e # Installs and typechecks the packed npm package in a fresh project.
zig build run    # Runs the Zig example against the public module.
```

### Formal Verification (Lean 4)

[`formal/ChainsFormal.lean`](formal/ChainsFormal.lean) mechanically proves chain-ID uniqueness, lookup bijection, exact Go/Zig half-open binary-search soundness and completeness, `${...}` template-RPC rejection soundness, overlay merge strict ordering, and compatibility alias resolution soundness (0 `sorry`, 0 custom axioms, `-DwarningAsError=true`):

```sh
cd formal && lake build
```

### Benchmarks

```sh
bun run bench        # TS O(1) lookup across all 3,262 chains (hit/miss/alias, p50/p95/p99, ops/sec)
bun run bench -- --smoke
zig build bench      # Zig O(log n) binary search benchmark
go test ./src -run '^$' -bench '^BenchmarkLookup$' -benchtime 200ms
```

The benchmarks exercise successful, unsuccessful, and compatibility-alias lookups with warmup and percentile latency reporting. CI checks their results and reports timings without machine-specific thresholds.

### Refresh the snapshots

```sh
bun run update-ethereum-lists <full-ethereum-lists-chains-commit-sha>
bun run update-chainlist <full-DefiLlama-chainlist-commit-sha>
bun run generate
bun run check:generated
```

Review the source revisions and generated changes together. If an upstream refresh removes a chain ID or renames a `shortName`, preserve the old record or alias in [data/compatibility.json](data/compatibility.json) before regenerating. `generate` rebuilds the TypeScript, JavaScript, declarations, Zig and Go files. `check:generated` reports any differences without modifying those files.
