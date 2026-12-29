// Statistical lookup benchmark with a zero-tolerance parity gate.
//
//   bun run bench                 full run
//   bun run bench -- --smoke      short run for CI
//   bun run bench -- --json       machine-readable output
//
// Order of work:
//   1. Parity gate. Every ID of every workload is resolved through
//      `getChainById`, the `chainById` index, a linear scan of `allChains`, and a
//      TypeScript port of the Zig/Go binary search. Any difference aborts the run
//      before a single timing is taken. The binary search must also stay within
//      the probe bound ceil(log2(n + 1)) proved in formal/ and verify/smt/.
//   2. First timed pass. Measure one batch per workload before warmup. The
//      parity gate already called getChainById on these IDs. The JSON field
//      keeps its original name, coldNsPerOp.
//   3. Warm passes. Workloads are interleaved batch by batch so drift in machine
//      state (frequency scaling, GC, neighbors) spreads across all of them.
//   4. Scaling. The same hit workload against indexes built from registry
//      prefixes of increasing size, next to a binary search over the same
//      prefix. The probe count grows with log2(n) and is gated by its bound;
//      the index does one keyed read at every size, and its measured cost
//      moves only with memory locality.
//
// Timings are reported, never gated: thresholds are machine-specific. Only
// correctness gates the exit code.

import { missingIds } from "./misses";
import compatibility from "../data/compatibility.json";
import { type Chain, allChains, chainById, getChainById } from "../index";

interface BenchmarkStats {
  name: string;
  items: number;
  batches: number;
  opsPerBatch: number;
  totalOps: number;
  // First timed batch. The parity gate has already resolved the same IDs.
  coldNsPerOp: number;
  minNsPerOp: number;
  meanNsPerOp: number;
  p50NsPerOp: number;
  p95NsPerOp: number;
  p99NsPerOp: number;
  iqrNsPerOp: number;
  opsPerSec: number;
}

interface Workload {
  name: string;
  ids: readonly number[];
  expectedFoundPerPass: number;
  innerRepeats: number;
  samples: number[];
  coldNs: number;
}

const args = new Set(Bun.argv.slice(2));
const smoke = args.has("--smoke") || process.env.BENCH_SMOKE === "1";
const jsonOut = args.has("--json");

const WARMUP_BATCHES = smoke ? 4 : 15;
const SAMPLE_BATCHES = smoke ? 12 : 60;
const INNER_REPEATS_ALL = smoke ? 4 : 20;
const INNER_REPEATS_ALIAS = smoke ? 200 : 1_000;

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx]!;
}

// TypeScript port of `getChainById` in src/chains.zig and `GetChainByID` in
// src/chains.go, with a probe counter.
function binarySearch(
  registry: readonly Chain[],
  chainId: number,
): { chain: Chain | undefined; probes: number } {
  let low = 0;
  let high = registry.length;
  let probes = 0;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const chain = registry[middle]!;
    probes++;
    if (chain.chainId === chainId) return { chain, probes };
    if (chain.chainId < chainId) low = middle + 1;
    else high = middle;
  }
  return { chain: undefined, probes };
}

function probeBound(size: number): number {
  let bound = 0;
  while (2 ** bound <= size) bound++;
  return bound;
}

// 1. All canonical chains (hit workload)
const hitIds = allChains.map((chain) => chain.chainId);

// 2. Guaranteed misses: high IDs, interior gaps, 0, negative and unsafe numbers
const missIds = missingIds(hitIds);
missIds.splice(0, 3, 0, -1, Number.MAX_SAFE_INTEGER + 1);

// 3. Backwards-compatibility alias IDs from data/compatibility.json
const aliasIds = Object.keys(compatibility.shortNames).map((id) => Number(id));

const workloads: Workload[] = [
  {
    name: `hit (all ${hitIds.length} chains)`,
    ids: hitIds,
    expectedFoundPerPass: hitIds.length,
    innerRepeats: INNER_REPEATS_ALL,
    samples: [],
    coldNs: 0,
  },
  {
    name: `miss (${missIds.length} unknown IDs)`,
    ids: missIds,
    expectedFoundPerPass: 0,
    innerRepeats: INNER_REPEATS_ALL,
    samples: [],
    coldNs: 0,
  },
  {
    name: `alias (${aliasIds.length} compat aliases)`,
    ids: aliasIds,
    expectedFoundPerPass: aliasIds.length,
    innerRepeats: INNER_REPEATS_ALIAS,
    samples: [],
    coldNs: 0,
  },
];

// ---------------------------------------------------------------------------
// 1. Zero-tolerance parity gate
// ---------------------------------------------------------------------------

const linearIndex = new Map<number, Chain>();
for (const chain of allChains) {
  if (linearIndex.has(chain.chainId))
    throw new Error(`Parity gate: duplicate chain ID ${chain.chainId}`);
  linearIndex.set(chain.chainId, chain);
}
const bound = probeBound(allChains.length);
let parityChecks = 0;
let maxProbes = 0;
for (const workload of workloads) {
  let found = 0;
  for (const id of workload.ids) {
    const viaFunction = getChainById(id);
    const viaLinear = linearIndex.get(id);
    const viaIndex =
      Number.isSafeInteger(id) && id > 0 ? chainById[id] : undefined;
    const viaSearch = binarySearch(allChains, id);
    if (
      viaFunction !== viaLinear ||
      viaFunction !== viaIndex ||
      viaFunction !== viaSearch.chain
    ) {
      throw new Error(
        `Parity gate: lookup paths disagree on ${id} in ${workload.name}`,
      );
    }
    if (viaFunction !== undefined && viaFunction.chainId !== id)
      throw new Error(`Parity gate: wrong record returned for ${id}`);
    if (viaSearch.probes > bound) {
      throw new Error(
        `Parity gate: ${viaSearch.probes} probes for ${id} exceeds the bound ${bound}`,
      );
    }
    maxProbes = Math.max(maxProbes, viaSearch.probes);
    if (viaFunction !== undefined) found++;
    parityChecks++;
  }
  if (found !== workload.expectedFoundPerPass) {
    throw new Error(
      `Parity gate: ${workload.name} found ${found}, expected ${workload.expectedFoundPerPass}`,
    );
  }
}

// ---------------------------------------------------------------------------
// 2 and 3. First timed pass, then interleaved warm sampling
// ---------------------------------------------------------------------------

function execBatch(workload: Workload, repeats: number): number {
  const { ids } = workload;
  let found = 0;
  const start = Bun.nanoseconds();
  for (let repeat = 0; repeat < repeats; repeat++) {
    for (let i = 0; i < ids.length; i++) {
      if (getChainById(ids[i]!) !== undefined) found++;
    }
  }
  const elapsedNs = Bun.nanoseconds() - start;
  if (found !== workload.expectedFoundPerPass * repeats) {
    throw new Error(
      `Benchmark integrity failure in ${workload.name}: got ${found} hits, expected ${workload.expectedFoundPerPass * repeats}`,
    );
  }
  return elapsedNs;
}

for (const workload of workloads) {
  workload.coldNs = execBatch(workload, 1) / workload.ids.length;
}
for (let w = 0; w < WARMUP_BATCHES; w++) {
  for (const workload of workloads) execBatch(workload, workload.innerRepeats);
}
for (let b = 0; b < SAMPLE_BATCHES; b++) {
  // Rotate the starting workload so no workload always runs first.
  for (let k = 0; k < workloads.length; k++) {
    const workload = workloads[(b + k) % workloads.length]!;
    const opsPerBatch = workload.ids.length * workload.innerRepeats;
    workload.samples.push(
      execBatch(workload, workload.innerRepeats) / opsPerBatch,
    );
  }
}

const results: BenchmarkStats[] = workloads.map((workload) => {
  const sorted = [...workload.samples].sort((a, b) => a - b);
  const opsPerBatch = workload.ids.length * workload.innerRepeats;
  const meanNsPerOp =
    sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  return {
    name: workload.name,
    items: workload.ids.length,
    batches: sorted.length,
    opsPerBatch,
    totalOps: opsPerBatch * sorted.length,
    coldNsPerOp: workload.coldNs,
    minNsPerOp: sorted[0]!,
    meanNsPerOp,
    p50NsPerOp: percentile(sorted, 50),
    p95NsPerOp: percentile(sorted, 95),
    p99NsPerOp: percentile(sorted, 99),
    iqrNsPerOp: percentile(sorted, 75) - percentile(sorted, 25),
    opsPerSec: meanNsPerOp > 0 ? 1e9 / meanNsPerOp : 0,
  };
});

// ---------------------------------------------------------------------------
// 4. Scaling: index lookup vs binary-search probes across registry sizes
// ---------------------------------------------------------------------------

interface ScalingPoint {
  size: number;
  indexP50NsPerOp: number;
  searchP50NsPerOp: number;
  meanProbes: number;
  maxProbes: number;
  probeBound: number;
}

const scalingSizes = [64, 256, 1024, allChains.length].filter(
  (size, index, sizes) =>
    size <= allChains.length && sizes.indexOf(size) === index,
);
const scalingRepeats = smoke ? 20 : 200;
const scaling: ScalingPoint[] = scalingSizes.map((size) => {
  const registry = allChains.slice(0, size);
  const index: Record<number, Chain> = Object.fromEntries(
    registry.map((chain) => [chain.chainId, chain]),
  );
  const ids = registry.map((chain) => chain.chainId);
  // Equal work per sample at every size, so the samples are comparable.
  const passes = Math.max(1, Math.round(allChains.length / size));
  let probes = 0;
  let worst = 0;
  for (const id of ids) {
    const result = binarySearch(registry, id);
    if (result.chain !== index[id])
      throw new Error(`Parity gate: prefix ${size} disagrees on ${id}`);
    probes += result.probes;
    worst = Math.max(worst, result.probes);
  }
  if (worst > probeBound(size))
    throw new Error(`Parity gate: prefix ${size} exceeds its probe bound`);

  const indexSamples: number[] = [];
  const searchSamples: number[] = [];
  for (let repeat = 0; repeat < scalingRepeats + 5; repeat++) {
    let found = 0;
    let start = Bun.nanoseconds();
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < ids.length; i++) {
        if (index[ids[i]!] !== undefined) found++;
      }
    }
    const indexNs = Bun.nanoseconds() - start;
    start = Bun.nanoseconds();
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < ids.length; i++) {
        if (binarySearch(registry, ids[i]!).chain !== undefined) found++;
      }
    }
    const searchNs = Bun.nanoseconds() - start;
    if (found !== 2 * passes * ids.length)
      throw new Error(`Benchmark integrity failure at prefix ${size}`);
    if (repeat >= 5) {
      indexSamples.push(indexNs / (passes * ids.length));
      searchSamples.push(searchNs / (passes * ids.length));
    }
  }
  indexSamples.sort((a, b) => a - b);
  searchSamples.sort((a, b) => a - b);
  return {
    size,
    indexP50NsPerOp: percentile(indexSamples, 50),
    searchP50NsPerOp: percentile(searchSamples, 50),
    meanProbes: probes / ids.length,
    maxProbes: worst,
    probeBound: probeBound(size),
  };
});

if (jsonOut) {
  console.log(
    JSON.stringify(
      {
        registrySize: allChains.length,
        smoke,
        warmupBatches: WARMUP_BATCHES,
        sampleBatches: SAMPLE_BATCHES,
        parity: { checks: parityChecks, divergences: 0, maxProbes, bound },
        results,
        scaling,
      },
      null,
      2,
    ),
  );
} else {
  const fmt = (value: number) => value.toFixed(2).padStart(10);
  console.log(
    `@tevm/chains TS O(1) lookup benchmark (${allChains.length} chains, mode=${smoke ? "smoke" : "full"}, warmup=${WARMUP_BATCHES}, samples=${SAMPLE_BATCHES}, interleaved)`,
  );
  console.log(
    `parity gate: ${parityChecks} lookups x 4 paths (getChainById, chainById, linear scan, binary search), 0 divergences; max binary-search probes ${maxProbes} <= bound ${bound}`,
  );
  console.log(
    "workload (ns/op)".padEnd(30) +
      ["first", "min", "p50", "p95", "p99", "IQR"]
        .map((label) => label.padStart(10))
        .join("") +
      "ops/sec".padStart(16) +
      "total ops".padStart(13),
  );
  console.log("-".repeat(119));
  for (const r of results) {
    console.log(
      r.name.padEnd(30) +
        fmt(r.coldNsPerOp) +
        fmt(r.minNsPerOp) +
        fmt(r.p50NsPerOp) +
        fmt(r.p95NsPerOp) +
        fmt(r.p99NsPerOp) +
        fmt(r.iqrNsPerOp) +
        Math.round(r.opsPerSec).toLocaleString("en-US").padStart(16) +
        r.totalOps.toLocaleString("en-US").padStart(13),
    );
  }
  console.log("");
  console.log(
    "scaling (hit workload)".padEnd(30) +
      "index p50".padStart(12) +
      "search p50".padStart(12) +
      "mean probes".padStart(13) +
      "max probes".padStart(12) +
      "bound".padStart(8),
  );
  console.log("-".repeat(87));
  for (const point of scaling) {
    console.log(
      `registry prefix n=${point.size}`.padEnd(30) +
        point.indexP50NsPerOp.toFixed(2).padStart(12) +
        point.searchP50NsPerOp.toFixed(2).padStart(12) +
        point.meanProbes.toFixed(2).padStart(13) +
        String(point.maxProbes).padStart(12) +
        String(point.probeBound).padStart(8),
    );
  }
}
