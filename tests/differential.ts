// Cross-language differential oracle fuzzer.
//
// Feeds one deterministic stream of chain ID queries to four implementations and
// requires byte-identical answers:
//
//   1. the Lean 4 model (`formal/ChainsOracle.lean`): merges the three data layers
//      with the verified `buildRegistryList` and answers with the verified
//      `binarySearch` and `tsGetChainById`,
//   2. TypeScript `getChainById` (in process),
//   3. Zig `getChainById` (`zig-out/bin/chains-lookup`),
//   4. Go `GetChainByID` and `ChainByID` (`cmd/chains-lookup`).
//
// Any difference is a failure; there is no tolerance and no retry.
//
//   bun run test:differential
//   DIFF_QUERIES=1000000 DIFF_SEED=7 bun run test:differential
//
// Prerequisites: `cd formal && lake build`, Zig and Go toolchains on PATH.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allChains, getChainById } from "../index";

const root = join(import.meta.dir, "..");
const QUERIES = Number(process.env.DIFF_QUERIES ?? "200000");
const SEED = BigInt(process.env.DIFF_SEED ?? "20261206");
const ORACLE =
  process.env.CHAINS_ORACLE ??
  join(root, "formal/.lake/build/bin/chains_oracle");
if (!Number.isSafeInteger(QUERIES) || QUERIES <= 0)
  throw new Error("DIFF_QUERIES must be a positive integer");

const U64_MAX = (1n << 64n) - 1n;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

// splitmix64: deterministic, seedable, full 64-bit output.
function splitmix64(seed: bigint) {
  let state = seed & U64_MAX;
  return (): bigint => {
    state = (state + 0x9e3779b97f4a7c15n) & U64_MAX;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & U64_MAX;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & U64_MAX;
    return z ^ (z >> 31n);
  };
}

const hex = (text: string) => Buffer.from(text, "utf8").toString("hex");
const isHttp = (rpc: string) =>
  rpc.startsWith("https://") || rpc.startsWith("http://");

interface LayerChain {
  chainId: number;
  shortName: string;
  rpc: string[];
}

async function layer(file: string): Promise<LayerChain[]> {
  const snapshot = (await Bun.file(join(root, "data", file)).json()) as {
    chains: LayerChain[];
  };
  return snapshot.chains;
}

function layerFile(chains: readonly LayerChain[]): string {
  return chains
    .map((chain) => {
      for (const rpc of chain.rpc) {
        if (/[\t\n\r]/.test(rpc))
          throw new Error(
            `RPC URL with a control character in chain ${chain.chainId}`,
          );
      }
      return [chain.chainId, hex(chain.shortName), ...chain.rpc].join("\t");
    })
    .join("\n");
}

function buildQueries(): string[] {
  const next = splitmix64(SEED);
  const known = allChains.map((chain) => BigInt(chain.chainId));
  const pick = () => known[Number(next() % BigInt(known.length))]!;
  const clamp = (value: bigint) =>
    value < 0n ? 0n : value > U64_MAX ? U64_MAX : value;
  const fixed = [
    0n,
    1n,
    2n,
    (1n << 31n) - 1n,
    1n << 31n,
    (1n << 32n) - 1n,
    1n << 32n,
    (1n << 32n) + 1n,
    MAX_SAFE - 1n,
    MAX_SAFE,
    MAX_SAFE + 1n,
    MAX_SAFE + 2n,
    MAX_SAFE + 3n,
    (1n << 63n) - 1n,
    1n << 63n,
    U64_MAX - 1n,
    U64_MAX,
  ];
  // Every registered chain and both neighbors, then the fixed boundaries.
  const queries: bigint[] = [];
  for (const id of known) queries.push(clamp(id - 1n), id, id + 1n);
  queries.push(...fixed);
  while (queries.length < QUERIES) {
    switch (queries.length % 8) {
      case 0:
        queries.push(pick());
        break;
      case 1:
        queries.push(clamp(pick() + (next() % 5n) - 2n));
        break;
      case 2:
        queries.push(next() % 100_000n);
        break;
      case 3:
        queries.push(pick() ^ (1n << (next() % 64n)));
        break;
      case 4:
        queries.push(next() % (MAX_SAFE + 1n));
        break;
      case 5:
        queries.push(clamp(MAX_SAFE - 4n + (next() % 9n)));
        break;
      case 6:
        queries.push((pick() * (1n << (next() % 12n))) & U64_MAX);
        break;
      default:
        queries.push(next());
    }
  }
  return queries.map(String);
}

function run(command: string[], label: string): string[] {
  const result = Bun.spawnSync(command, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0)
    throw new Error(
      `${label} failed (exit ${result.exitCode})\n${result.stderr.toString()}`,
    );
  return result.stdout.toString().split("\n").filter(Boolean);
}

if (!(await Bun.file(ORACLE).exists()))
  throw new Error(
    `Lean oracle not found at ${ORACLE}; run \`cd formal && lake build\` first`,
  );

const scratch = await mkdtemp(join(tmpdir(), "chains-differential-"));
try {
  const compatPath = join(scratch, "compat.tsv");
  const ethPath = join(scratch, "ethereum-lists.tsv");
  const chainlistPath = join(scratch, "chainlist.tsv");
  const queriesPath = join(scratch, "queries.txt");
  const queries = buildQueries();
  await Bun.write(compatPath, layerFile(await layer("compatibility.json")));
  await Bun.write(ethPath, layerFile(await layer("ethereum-lists.json")));
  await Bun.write(chainlistPath, layerFile(await layer("chainlist.json")));
  await Bun.write(queriesPath, `${queries.join("\n")}\n`);

  const lean = run(
    [ORACLE, compatPath, ethPath, chainlistPath, queriesPath],
    "Lean oracle",
  );
  if (lean.length === 0)
    throw new Error("Lean oracle returned no registry header");
  if (lean.length !== queries.length + 1)
    throw new Error(
      `Lean answered ${lean.length - 1} of ${queries.length} queries`,
    );
  const fields = lean[0]!.split("\t");
  const [tag, leanSize, leanSorted, leanTemplates] = fields;
  if (fields.length !== 4 || tag !== "#registry")
    throw new Error(`Lean header malformed: ${lean[0]}`);
  if (leanSize !== String(allChains.length))
    throw new Error(
      `Lean registry has ${leanSize} chains, TypeScript ${allChains.length}`,
    );
  if (leanSorted !== "1")
    throw new Error("Lean reports the merged registry is not sorted");
  if (leanTemplates !== "0")
    throw new Error(
      `Lean found ${leanTemplates} template RPC URLs in the data layers`,
    );

  run(["zig", "build"], "zig build");
  const zig = run(
    [join(root, "zig-out/bin/chains-lookup"), queriesPath],
    "Zig lookup",
  );
  const go = run(
    ["go", "run", "./cmd/chains-lookup", queriesPath],
    "Go lookup",
  );

  const failures: string[] = [];
  const fail = (message: string) => {
    if (failures.length < 20) failures.push(message);
    else if (failures.length === 20) failures.push("...");
  };

  for (const [label, lines] of [
    ["Zig", zig],
    ["Go", go],
  ] as const) {
    if (lines[0] !== `#registry\t${allChains.length}`)
      fail(`${label} header ${lines[0]} != registry size ${allChains.length}`);
    if (lines.length !== queries.length + 1)
      fail(
        `${label} answered ${lines.length - 1} of ${queries.length} queries`,
      );
  }

  let hits = 0;
  let misses = 0;
  let unsafe = 0;
  for (let i = 0; i < queries.length && failures.length <= 20; i++) {
    const query = queries[i]!;
    const leanFields = lean[i + 1]!.split("\t");
    const [id, short] = leanFields;
    if (id !== query) {
      fail(`Lean answered query ${query} with ${lean[i + 1]}`);
      continue;
    }
    const leanHit = short !== "-";
    const tsFlag = leanFields[leanHit ? 4 : 2];
    // The Lean TypeScript model and the Lean Zig/Go model must agree (theorem
    // `registry_cross_language_parity`); the oracle re-checks it per query.
    if (tsFlag !== (leanHit ? "1" : "0"))
      fail(`Lean models disagree on ${query}: ${lean[i + 1]}`);

    const chain = getChainById(Number(query));
    const ts =
      chain === undefined
        ? `${query}\t-`
        : `${chain.chainId}\t${hex(chain.shortName)}\t${chain.rpc.filter(isHttp).length}\t${chain.rpc.length}`;
    const leanFull = leanHit ? leanFields.slice(0, 4).join("\t") : `${id}\t-`;
    const leanShort = leanHit ? leanFields.slice(0, 3).join("\t") : `${id}\t-`;
    if (ts !== leanFull) fail(`TypeScript ${ts} != Lean ${leanFull}`);
    if (zig[i + 1] !== leanShort)
      fail(`Zig ${zig[i + 1]} != Lean ${leanShort}`);
    if (go[i + 1] !== leanShort) fail(`Go ${go[i + 1]} != Lean ${leanShort}`);

    if (leanHit) hits++;
    else misses++;
    if (BigInt(query) > MAX_SAFE) unsafe++;
  }

  if (failures.length) {
    console.error(failures.join("\n"));
    throw new Error(
      `differential oracle: ${failures.length} divergence(s) across ${queries.length} queries (seed ${SEED})`,
    );
  }
  console.log(
    `differential oracle passed: ${queries.length} queries x 4 implementations (Lean model, TypeScript, Zig, Go), ` +
      `${hits} hits, ${misses} misses, ${unsafe} above Number.MAX_SAFE_INTEGER, ` +
      `registry ${allChains.length} chains, seed ${SEED}, 0 divergences`,
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
