import { Glob } from "bun";
import { appendFileSync, readFileSync } from "fs";

const out = process.env.UPHILL_METRICS;
if (!out) {
  console.error("UPHILL_METRICS is not set");
  process.exit(1);
}

const lines: string[] = [];
const q = (s: string) => JSON.stringify(s);
const count = (file: string, pattern: RegExp) =>
  (readFileSync(file, "utf8").match(pattern) ?? []).length;

// 1. TypeScript test blocks
let tsTests = 0;
for (const file of new Glob("tests/*.test.ts").scanSync("."))
  tsTests += count(file, /^[ \t]*test\(/gm);
lines.push(`ts-tests ${tsTests}`);

// 2. Fuzz targets: TypeScript fuzz tests, Zig fuzz test blocks and the Zig
//    adversarial runner, Go native fuzz functions, and the differential oracle.
const fuzzTargets =
  count("tests/fuzz.test.ts", /^test\("fuzz:/gm) +
  count("src/fuzz.zig", /^test "fuzz /gm) +
  count("src/fuzz.zig", /^pub fn main\(/gm) +
  count("src/chains_test.go", /^func Fuzz\w+\(/gm) +
  count("tests/differential.ts", /^function buildQueries\(/gm);
lines.push(`fuzz-targets ${fuzzTargets}`);

// 3. Parity gates in the benchmarks: the code that runs one, not its messages
//    or a function nothing calls.
const gates: [string, RegExp][] = [
  [
    "bench/run.ts",
    /^for \(const workload of workloads\) \{(?:(?!^\})[\s\S])*?viaFunction !== viaLinear(?:(?!^\})[\s\S])*?throw new Error\(/m,
  ],
  [
    "src/bench.zig",
    /^pub fn main\([^\n]*\n(?:(?!^\})[^\n]*\n)*?\s*const \w+ = try parityGate\(\);/m,
  ],
  [
    "src/chains_test.go",
    /func BenchmarkLookup\(b \*testing\.B\) \{\s+requireLookupParity\(b\)/,
  ],
];
for (const [file, pattern] of gates) {
  lines.push(
    pattern.test(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, ""))
      ? `bench-parity-gate ${file} pass`
      : `bench-parity-gate ${file} fail note ${q("parity gate missing")}`,
  );
}

appendFileSync(out, lines.join("\n") + "\n");
