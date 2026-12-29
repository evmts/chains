# chains

[![CI](https://github.com/evmts/chains/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/chains/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Formal Verification](https://github.com/evmts/chains/actions/workflows/verify.yml/badge.svg)](https://github.com/evmts/chains/actions/workflows/verify.yml)
[![Formal Verification: Lean 4](<https://img.shields.io/badge/Formal-Lean%204%20(0%20sorry)-brightgreen.svg>)](formal/ChainsFormal.lean)

Chain IDs, RPC URLs, native currencies and explorers from [ethereum-lists/chains](https://github.com/ethereum-lists/chains) overlaid with the [DefiLlama Chainlist additional registry](https://github.com/DefiLlama/chainlist/tree/main/constants/additionalChainRegistry), available as TypeScript, Zig and Go constants. Lookups use local data and do not contact RPC endpoints.

See [docs/architecture.md](docs/architecture.md) for the data pipeline, merge precedence, backwards-compatibility aliases, and lookup guarantees, [SAFETY.md](SAFETY.md) for the safety audit, and [AGENTS.md](AGENTS.md) for maintainer/agent conventions.

## TypeScript and JavaScript

```sh
bun add github:evmts/chains
```

The example uses the GitHub version. Check `npm view @tevm/chains version` before installing from npm. Version `0.0.1` [lacks the Ethereum and Base constants](https://github.com/evmts/chains/issues/1) used below.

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
console.log(allChains[0]?.chainId); // 1
console.log(getChainById(-1)); // undefined
console.log(getChainById(1.5)); // undefined
```

`getChainById` performs an `O(1)` lookup in `chainById` and returns `undefined` for unknown IDs and for values that are not positive safe integers. Direct index reads also have type `Chain | undefined`. The package ships ESM and TypeScript declarations.

## Zig

Use Zig 0.17.1. From a Zig project, fetch a pinned commit from this repository:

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

## Coding agents

[skills/tevm-chains/SKILL.md](skills/tevm-chains/SKILL.md) is an agent skill. It teaches a coding agent to look chains up in this package instead of writing chain IDs, RPC URLs and explorer URLs from memory. It covers the lookup functions, how constants are named in each language, and where TypeScript, Zig and Go differ.

```sh
npx skills add evmts/chains --skill tevm-chains
```

The npm package lists the file in `files`, so a release that includes it installs it at `node_modules/@tevm/chains/skills/tevm-chains/SKILL.md`. `bun run test:skill` runs every TypeScript example in the skill and checks each constant it names against the generated TypeScript, Zig and Go sources.

This project has no MCP server. A lookup is one local function call with no network access, and a server would add a process and tool schemas to do the same thing.

## Data sources and compatibility

[data/ethereum-lists.json](data/ethereum-lists.json) records the pinned `ethereum-lists/chains` commit and base registry snapshot (with `${...}` and `{...}` API-key template RPC URLs stripped). [data/chainlist.json](data/chainlist.json) records the pinned DefiLlama Chainlist commit and additional registry snapshot, which overlays `ethereum-lists/chains` on shared chain IDs (such as HyperEVM `999`, Monad `143`, and MegaETH `4326`). [data/compatibility.json](data/compatibility.json) retains records removed since the first release and aliases for renamed constants. Upstream licenses are included in [LICENSE.ethereum-lists](LICENSE.ethereum-lists) and [LICENSE.chainlist](LICENSE.chainlist); this repository is licensed under [LICENSE](LICENSE).

TypeScript preserves upstream metadata and all non-template RPC URL schemes. Zig and Go expose HTTP and HTTPS RPC URLs and use the chain ID when upstream omits the network ID. The snapshot uses `shortName` when upstream omits `chain` and reads `url` from structured RPC entries. Treat all exported chain records and collections as read-only.

## Development

Install Bun 1.4.5, Zig 0.17.1 and Go 1.23.4. CI uses these versions. The formal checks also need Lean 4.35.0 (through `elan`), Z3 and Python 3. The checked-in snapshots make ordinary builds and generation independent of the upstream repositories.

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
bun run test # Unit, registry, snapshot, workflow and oracle diagnostics.
bun run test:property
bun run test:fuzz
bun run test:skill # Runs the examples in skills/tevm-chains/SKILL.md.
zig build test
zig build fuzz
go test ./...
go test ./src -run '^$' -fuzz '^FuzzGetChainByID$' -fuzztime 5s -parallel 2
bun run test:e2e # Installs and typechecks the packed npm package in a fresh project.
zig build run    # Runs the Zig example against the public module.
```

### Verification, testing, safety audit and benchmarks

The table records historical results. For current counts, use `python3 scripts/check-safety-audit.py --stats` and `go test -v ./src -run "^FuzzGetChainByID$"`. The current build requires Zig 0.17.1 or later.

Every number in this table was produced by one run of the listed command in a 4-vCPU Linux x86-64 container on 2026-12-06 (Bun 1.4.4, Zig 0.15.2, Go 1.26.10, Lean 4.35.0, Z3 4.8.12).

| Layer                 | Command                                           | Result                                                                                                                                                                           |
| --------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lean 4 proofs         | `cd formal && lake build`                         | 98 theorems in 10 modules; build-time audit checks 125 theorem constants: 0 `sorry`, axioms limited to `propext`, `Classical.choice`, `Quot.sound`                               |
| SMT proofs (Z3)       | `python3 verify/smt/run_smt_suite.py --check`     | 17 theorems `unsat` (13 source-pinned, 4 over the shipped 3,262-ID table), 16 vacuity checks `sat`, 15 source pins, ID tables identical across TS, JS, Zig, Go and `data/*.json` |
| SMT fail-closed test  | `python3 verify/smt/run_smt_suite.py --self-test` | 16 of 16 mutation checks pass (mutated pin, drifted source, overflowing midpoint, vacuous hypotheses, duplicate ID, unsorted table, solver error)                                |
| Differential oracle   | `bun run test:differential`                       | 200,000 queries x 4 implementations (Lean model, TypeScript, Zig, Go): 43,405 hits, 156,595 misses, 0 divergences                                                                |
| TypeScript tests      | `bun run test`, `test:property`, `test:fuzz`      | 7 unit, 3 property and 4 fuzz tests pass                                                                                                                                         |
| Zig fuzz              | `zig build fuzz`                                  | 25,000 adversarial `u64` probes and 3,262 exhaustive registry checks against a linear scan                                                                                       |
| Go tests and fuzz     | `go test ./...`                                   | Registry round trip, three-path parity gate, `FuzzGetChainByID` over a 3,264-entry seed corpus                                                                                   |
| Safety audit          | `python3 scripts/check-safety-audit.py --stats`   | 15 production files, 41 audited scopes, 136 operations, 0 drift against [SAFETY.md](SAFETY.md)                                                                                   |
| Benchmark parity gate | `bun run bench`, `zig build bench`                | TypeScript: 6,533 lookups x 4 paths, 0 divergences, at most 12 binary-search probes (bound 12). Zig: 6,524 lookups against a linear scan, 0 divergences                          |

#### Formal verification

[`formal/ChainsFormal/`](formal/ChainsFormal) holds the Lean 4 library; [`formal/ChainsFormal.lean`](formal/ChainsFormal.lean) lists the modules. It proves, for every registry and every chain ID:

- chain-ID uniqueness from strict ordering, and the lift from adjacent-pair ordering to pairwise ordering (`Registry`);
- soundness, completeness and uniqueness of the reference index lookup (`Lookup`);
- soundness and completeness of the exact Zig/Go half-open binary search, its equality with the index, an overflow-free midpoint, and a probe bound of `k` for fewer than `2^k` chains (`BinarySearch`);
- that the TypeScript guard-plus-index lookup equals the Zig/Go binary search on every unsigned chain ID (`TsGuard`, `Parity`);
- that the three-layer merge is strictly sorted, that the overlay wins on shared IDs, and that every merged record comes from a layer (`Merge`, `Parity`);
- that template-RPC stripping leaves the entire list unchanged exactly when no URL contains an opening brace, and that the HTTP(S) filter keeps the result template-free (`TemplateRpc`);
- concrete hits, misses and overlays derived from the general theorems, so none of them is vacuous (`Witness`).

`Audit.lean` runs at build time and fails `lake build` if any theorem depends on `sorryAx` or a non-standard axiom, or if a headline theorem is renamed or removed.

[`verify/smt/run_smt_suite.py`](verify/smt/run_smt_suite.py) generates one SMT-LIB2 file per theorem into [`verify/smt/proofs/`](verify/smt/proofs) and solves it with Z3. The proofs are bit-precise: 64-bit vectors for the Zig `usize` and Go `int` index arithmetic, IEEE-754 binary64 for JavaScript numbers. [`verify/smt/model_pins.json`](verify/smt/model_pins.json) hashes the exact source span of every modeled function in `scripts/generate.ts`, `scripts/chainlist.ts` and `src/chains.*`; editing one fails the suite until the model is re-reviewed and `--update-pins` is run. Four more theorems are regenerated on every run over the chain-ID table extracted from the shipped sources, and discharge the hypotheses of the Lean theorems (strictly increasing, positive, within the safe-integer range) on that table.

```sh
cd formal && lake build
python3 verify/smt/run_smt_suite.py --check
python3 verify/smt/run_smt_suite.py --self-test
```

#### Differential oracle

`lake build` also compiles the verified merge and lookup into the `chains_oracle` executable. [`tests/differential.ts`](tests/differential.ts) feeds one seeded query stream (every registered ID and its neighbors, bit flips, the `2^53` boundary, random `u64`) to the oracle, to TypeScript, to the Zig driver and to the Go driver, and fails on any difference.

```sh
cd formal && lake build && cd ..
bun run test:differential
DIFF_QUERIES=2000000 DIFF_SEED=7 bun run test:differential
```

#### Safety audit

[SAFETY.md](SAFETY.md) lists every network, filesystem, subprocess, parsing, cast, index and mutable-export boundary in production code with its evidence and a written argument. [`scripts/check-safety-audit.py`](scripts/check-safety-audit.py) rescans the sources and fails on any difference.

```sh
python3 scripts/check-safety-audit.py --self-test
python3 scripts/check-safety-audit.py --stats
```

#### Benchmarks

```sh
bun run bench        # TS: parity gate, first timed pass, interleaved warm samples, scaling table
bun run bench -- --smoke
zig build bench      # Zig: parity gate, interleaved hit/miss batches
go test ./src -run '^$' -bench '^BenchmarkLookup$' -benchtime 200ms
```

Each benchmark first runs a parity gate and aborts on any disagreement between lookup paths. Timings are reported, never gated, because thresholds are machine-specific.

The TypeScript `first` column measures the first timed batch before warmup. The parity check has already looked up the same IDs. The JSON field keeps its original name, `coldNsPerOp`.

The following tables show one run in the container described above.

| TypeScript workload (ns/op) | first |   min |   p50 |   p95 |   p99 |  IQR |
| --------------------------- | ----: | ----: | ----: | ----: | ----: | ---: |
| hit (all 3,262 chains)      | 77.40 |  9.44 | 10.70 | 18.79 | 19.90 | 2.51 |
| miss (3,262 unknown IDs)    | 73.47 | 25.01 | 28.20 | 45.10 | 47.94 | 7.47 |
| alias (9 compat aliases)    | 75.56 | 11.97 | 12.47 | 22.98 | 25.83 | 3.74 |

| Registry prefix | Index p50 (ns/op) | Binary search p50 (ns/op) | Mean probes | Max probes | Probe bound |
| --------------: | ----------------: | ------------------------: | ----------: | ---------: | ----------: |
|              64 |              1.79 |                     44.33 |        5.13 |          7 |           7 |
|             256 |              1.65 |                     73.51 |        7.04 |          9 |           9 |
|           1,024 |              2.59 |                    116.89 |        9.01 |         11 |          11 |
|           3,262 |             10.80 |                    146.04 |       10.75 |         12 |          12 |

| Zig workload (ns/op) | min |  p50 |  p95 |  p99 | IQR |
| -------------------- | --: | ---: | ---: | ---: | --: |
| hit                  | 8.7 | 14.8 | 30.5 | 34.1 | 8.9 |
| miss                 | 8.3 |  9.0 | 12.4 | 13.1 | 1.3 |

The Zig timings above predate the change to compile the lookup module in `ReleaseFast`. Rerun `zig build bench` before comparing results.

The index does one keyed read at every registry size; its cost rises with the memory footprint of the index, not with a probe count. The binary search probe count is exact and matches the proved bound.

#### Continuous checks

[`ci.yml`](.github/workflows/ci.yml) runs lint, generation, tests, short fuzzing, benchmarks, the safety audit and the Lean build. [`verify.yml`](.github/workflows/verify.yml) runs the SMT suite with its fail-closed self-test, the Lean build and the safety audit. [`fuzz.yml`](.github/workflows/fuzz.yml) runs the fuzzers and the differential oracle on every push and a deeper campaign nightly. [`uphill.yml`](.github/workflows/uphill.yml) scores the metrics in [`.agents/uphill/uphill.yaml`](.agents/uphill/uphill.yaml) against their baselines.

### Refresh the snapshots

```sh
bun run update-ethereum-lists <full-ethereum-lists-chains-commit-sha>
bun run update-chainlist <full-DefiLlama-chainlist-commit-sha>
bun run generate
bun run check:generated
```

Review the source revisions and generated changes together. If an upstream refresh removes a chain ID or renames a `shortName`, preserve the old record or alias in [data/compatibility.json](data/compatibility.json) before regenerating. `generate` rebuilds the TypeScript, JavaScript, declarations, Zig and Go files. `check:generated` reports any differences without modifying those files.

Append every previous slug to `shortNames` when a chain changes names again. For example, use `"7890": ["pcn", "pc"]` after a second rename. Keep the last generated files in place during a refresh. On a new naming collision the generator consults the previous declarations and records the owner in `data/compatibility.json`. Review that change with the generated files.

The refresh commands and generator serialize local writers and stage replacements under `.chains-publish/`. If a writer stops during replacement, run `bun run generate` before using the files. It restores the previous batch before reading the snapshots. Keep the recovery directory intact until the command succeeds.

### Retry an interrupted release

Rerun the release workflow on the same verified commit. If the version exists, the job skips npm publication only when the registry reports that commit in `gitHead` and its tarball integrity matches a fresh local pack. A mismatch or missing metadata stops the job for manual review.

## Checking the documented behavior

The example tests run the skill’s TypeScript blocks and compare the printed lines with their comments.
They check the constants table against the generated TypeScript, Zig and Go sources.
The unit tests check that looking up `CHAIN_ID_FLR14` returns `flr14` and that ID zero returns `undefined`.

After installing dependencies, run `bun test tests/skill.test.ts tests/unit.test.ts` from the repository root.

See [skill.test.ts](tests/skill.test.ts) and [unit.test.ts](tests/unit.test.ts).
Update this page in the same change as a [linked test](.smithers/doc-tests.json).
