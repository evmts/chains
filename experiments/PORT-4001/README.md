# PORT-4001: chain lookup and search without shipping the registry

Base: evmts/chains `408e4c73736166d249c5f971f3c21719476d1209`.

**Job.** A web app must name any chain a wallet reports, or find the chain a
person types, without downloading 3,262 full records. Today importing one ID
constant bundles the whole registry, and there is no search function.

**Decision: STAY.** The rule in `THRESHOLD.md` was written first. The atlas
format sends more bytes than plain JSON files on both tasks, so it is no
replacement. The best alternative's name search is 3.89x smaller than today,
short of the 4x needed for EXPERIMENT.

| | A: shipped | B: current stack | C: atlas |
| --- | ---: | ---: | ---: |
| One constant, esbuild, brotli bytes | 179,326 | 24 | not applicable |
| Record by ID, bytes sent | 179,636 | 561 | 52,556 |
| Record by name, bytes sent | 179,549 | 46,207 | 52,504 |
| Record by ID, slow 4G median ms | 1,726 | 768 | 1,331 |
| Record by name, slow 4G median ms | 1,747 | 1,528 | 1,417 |

Bytes are response bodies counted by the server. Times are 15 interleaved
Chrome 159 samples with a 1.6 Mbps, 150 ms, 4x CPU slowdown profile on a busy
4-core machine; the ranges overlap, so the name-search times do not separate B
from C.

The useful result is B's two `/* @__PURE__ */` marks on the `chainById`
initializer, which `build.mjs` applies to a copy. Upstream, that is a change to
`scripts/generate.ts`. It alters the pinned span `src/chains.ts::chainById`, so
the SMT pins need a maintainer's review.

**Known search failures.** 8 of 58 holdout queries miss. The registry calls
chain 10 "OP Mainnet", so `optimism` ranks a Goerli testnet first, and `bsc`
finds nothing. Do not connect a wallet to the first match without asking.

**Reopen the decision** if a curated alias table brings the holdout to 95% and
the search index is at most 43,400 brotli bytes including its aliases.

```sh
node build.mjs <repo> out
REPO=<repo> node --test atlas.test.mjs
node accuracy.mjs <repo> 1
node bench.mjs <repo> out <directory with esbuild and rollup installed> 15
node demo.mjs out arbitrun one
```
