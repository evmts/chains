import compatibility from "../data/compatibility.json";
import { allChains, chainById, getChainById } from "../index";

interface BenchmarkStats {
  name: string;
  items: number;
  batches: number;
  opsPerBatch: number;
  totalOps: number;
  meanNsPerOp: number;
  p50NsPerOp: number;
  p95NsPerOp: number;
  p99NsPerOp: number;
  opsPerSec: number;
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

function runSuite(
  name: string,
  ids: readonly number[],
  expectedFoundPerPass: number,
  innerRepeats: number,
): BenchmarkStats {
  const opsPerBatch = ids.length * innerRepeats;

  const execBatch = (): number => {
    let found = 0;
    const start = Bun.nanoseconds();
    for (let repeat = 0; repeat < innerRepeats; repeat++) {
      for (let i = 0; i < ids.length; i++) {
        if (getChainById(ids[i]!) !== undefined) {
          found++;
        }
      }
    }
    const elapsedNs = Bun.nanoseconds() - start;
    if (found !== expectedFoundPerPass * innerRepeats) {
      throw new Error(
        `Benchmark integrity failure in ${name}: got ${found} hits, expected ${expectedFoundPerPass * innerRepeats}`,
      );
    }
    return elapsedNs;
  };

  for (let w = 0; w < WARMUP_BATCHES; w++) {
    execBatch();
  }

  const samplesNsPerOp: number[] = [];
  let totalElapsedNs = 0;
  for (let b = 0; b < SAMPLE_BATCHES; b++) {
    const elapsedNs = execBatch();
    totalElapsedNs += elapsedNs;
    samplesNsPerOp.push(elapsedNs / opsPerBatch);
  }

  samplesNsPerOp.sort((a, b) => a - b);
  const totalOps = opsPerBatch * SAMPLE_BATCHES;
  const meanNsPerOp = totalElapsedNs / totalOps;
  const p50NsPerOp = percentile(samplesNsPerOp, 50);
  const p95NsPerOp = percentile(samplesNsPerOp, 95);
  const p99NsPerOp = percentile(samplesNsPerOp, 99);
  const opsPerSec = totalElapsedNs > 0 ? (totalOps * 1e9) / totalElapsedNs : 0;

  return {
    name,
    items: ids.length,
    batches: SAMPLE_BATCHES,
    opsPerBatch,
    totalOps,
    meanNsPerOp,
    p50NsPerOp,
    p95NsPerOp,
    p99NsPerOp,
    opsPerSec,
  };
}

// 1. All 3,262 canonical chains (hit workload)
const hitIds = allChains.map((chain) => chain.chainId);

// 2. Guaranteed misses: mix of high IDs, interior gaps, 0, and unsafe/invalid numbers
const missIds = hitIds.map((id, index) => {
  if (index === 0) return 0;
  if (index === 1) return -1;
  if (index === 2) return Number.MAX_SAFE_INTEGER + 1;
  const candidate = id + 1;
  if (chainById[candidate] === undefined) return candidate;
  return Number.MAX_SAFE_INTEGER - index;
});

// 3. Backwards-compatibility alias IDs from data/compatibility.json
const aliasIds = Object.keys(compatibility.shortNames).map((id) => Number(id));
for (const id of aliasIds) {
  if (getChainById(id) === undefined) {
    throw new Error(`Compatibility alias target chain ${id} missing`);
  }
}

const results: BenchmarkStats[] = [
  runSuite(
    `hit (all ${hitIds.length} chains)`,
    hitIds,
    hitIds.length,
    INNER_REPEATS_ALL,
  ),
  runSuite(
    `miss (${missIds.length} unknown IDs)`,
    missIds,
    0,
    INNER_REPEATS_ALL,
  ),
  runSuite(
    `alias (${aliasIds.length} compat aliases)`,
    aliasIds,
    aliasIds.length,
    INNER_REPEATS_ALIAS,
  ),
];

if (jsonOut) {
  console.log(
    JSON.stringify(
      {
        registrySize: allChains.length,
        smoke,
        warmupBatches: WARMUP_BATCHES,
        sampleBatches: SAMPLE_BATCHES,
        results,
      },
      null,
      2,
    ),
  );
} else {
  console.log(
    `@tevm/chains TS O(1) lookup benchmark (${allChains.length} chains, mode=${smoke ? "smoke" : "full"}, warmup=${WARMUP_BATCHES}, samples=${SAMPLE_BATCHES})`,
  );
  console.log(
    "workload".padEnd(32) +
      "p50 (ns/op)".padStart(14) +
      "p95 (ns/op)".padStart(14) +
      "p99 (ns/op)".padStart(14) +
      "ops/sec".padStart(18) +
      "total ops".padStart(14),
  );
  console.log("-".repeat(106));
  for (const r of results) {
    console.log(
      r.name.padEnd(32) +
        r.p50NsPerOp.toFixed(2).padStart(14) +
        r.p95NsPerOp.toFixed(2).padStart(14) +
        r.p99NsPerOp.toFixed(2).padStart(14) +
        Math.round(r.opsPerSec).toLocaleString("en-US").padStart(18) +
        r.totalOps.toLocaleString("en-US").padStart(14),
    );
  }
}
