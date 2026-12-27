import { missingIds } from "../bench/misses";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allChains } from "../index";

function run(command: string[], cwd: string) {
  const result = Bun.spawnSync(command, {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (result.exitCode !== 0) throw new Error(`Failed: ${command.join(" ")}`);
}

const [missing] = missingIds(
  allChains.map((chain) => chain.chainId),
  1,
);
const root = join(import.meta.dir, "..");
const consumer = await mkdtemp(join(tmpdir(), "chains-consumer-"));
try {
  run(
    [
      process.execPath,
      "pm",
      "pack",
      "--filename",
      join(consumer, "chains.tgz"),
      "--quiet",
    ],
    root,
  );
  await Bun.write(
    join(consumer, "package.json"),
    JSON.stringify({
      name: "chains-package-smoke-test",
      private: true,
      type: "module",
      dependencies: { "@tevm/chains": "file:./chains.tgz" },
    }),
  );
  await Bun.write(
    join(consumer, "index.ts"),
    `
import { allChains, chainById, CHAIN_ID_BASE8453, CHAIN_ID_ETH1, CHAIN_ID_FLR14, getChainById, type Chain } from "@tevm/chains";
const chain: Chain | undefined = getChainById(CHAIN_ID_FLR14);
const eth: Chain | undefined = getChainById(CHAIN_ID_ETH1);
const base: Chain | undefined = getChainById(CHAIN_ID_BASE8453);
if (chain?.nativeCurrency.symbol !== "FLR" || chainById[14] !== chain ||
    eth?.name !== "Ethereum Mainnet" || base?.name !== "Base" ||
    allChains.length !== ${allChains.length} || getChainById(Number.MAX_SAFE_INTEGER + 1) !== undefined ||
    chainById[${missing}] !== undefined || getChainById(${missing}) !== undefined) {
  throw new Error("Installed package returned unexpected chain data");
}
`,
  );
  await Bun.write(
    join(consumer, "esm.mjs"),
    `
import assert from "node:assert/strict";
import { allChains, base8453, CHAIN_ID_BASE8453, getChainById } from "@tevm/chains";

// A JavaScript consumer must resolve the JavaScript entry and its named exports.
assert.ok(import.meta.resolve("@tevm/chains").endsWith(".js"), "JavaScript package entry");
assert.equal(base8453.chainId, CHAIN_ID_BASE8453, "named chain record");

// Build a client configuration from the published metadata without contacting endpoints.
const config = {
  rpcUrl: base8453.rpc.find((url) => url.startsWith("https://")),
  explorerUrl: base8453.explorers?.[0]?.url,
  currencyDecimals: base8453.nativeCurrency.decimals,
};
assert.deepEqual(config, {
  rpcUrl: "https://mainnet.base.org/",
  explorerUrl: "https://basescan.org",
  currencyDecimals: 18,
}, "Base client configuration");

// A consumer can select a WebSocket endpoint from the shipped registry.
const webSocketChain = allChains.find((chain) => chain.rpc.some((url) => url.startsWith("wss://")));
assert.ok(webSocketChain, "shipped registry contains a WebSocket RPC endpoint");

// A chain ID read from a hexadecimal provider response can exceed 32 bits.
const largeChain = allChains.find((chain) => chain.chainId > 0xffffffff);
assert.ok(largeChain, "shipped registry contains a chain ID above 32 bits");
const providerChainId = "0x" + largeChain.chainId.toString(16);
assert.equal(getChainById(Number(providerChainId)), largeChain, "lookup after parsing a large hexadecimal chain ID");
`,
  );
  await Bun.write(
    join(consumer, "lazy.cjs"),
    `
const assert = require("node:assert/strict");

// An existing CommonJS application can load the ESM package on demand.
async function main() {
  const { CHAIN_ID_ETH1, eth1, getChainById } = await import("@tevm/chains");
  assert.ok(eth1, "CommonJS can import a named chain record");
  assert.equal(getChainById(CHAIN_ID_ETH1), eth1, "CommonJS dynamic import");
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
`,
  );
  await Bun.write(
    join(consumer, "types.ts"),
    `
import { chainById, getChainById, type Chain, type Explorer, type NativeCurrency } from "@tevm/chains";

// A strict TypeScript consumer can use the public metadata types in its own API.
export function describeChain(chain: Chain) {
  const currency: NativeCurrency = chain.nativeCurrency;
  const explorer: Explorer | undefined = chain.explorers?.[0];
  return { symbol: currency.symbol, explorerUrl: explorer?.url };
}

// The lookup declaration accepts numbers and requires handling a missing record.
export function describeKnownChain(id: number) {
  const chain = getChainById(id);
  return chain === undefined ? undefined : describeChain(chain);
}
// @ts-expect-error The lookup takes a numeric chain ID.
getChainById("8453");
// @ts-expect-error The result must be checked before reading metadata.
getChainById(8453).name;
// @ts-expect-error Direct numeric indexing can miss under ordinary --strict.
chainById[${missing}].name;
`,
  );
  await Bun.write(
    join(consumer, "bundler.mts"),
    `
import { CHAIN_ID_BASE8453, base8453, type Chain } from "@tevm/chains";

// Consumers using bundler resolution can use literal IDs as configuration keys.
const id: 8453 = CHAIN_ID_BASE8453;
export const supportedChains: Record<typeof id, Chain> = { [id]: base8453 };
`,
  );
  run([process.execPath, "install", "--ignore-scripts"], consumer);
  if (
    await Bun.file(
      join(consumer, "node_modules/typescript/package.json"),
    ).exists()
  )
    throw new Error("A runtime install unexpectedly installed TypeScript");
  const tsc = [
    process.execPath,
    join(root, "node_modules/typescript/bin/tsc"),
    "--noEmit",
    "--strict",
    "--target",
    "esnext",
  ];
  run([...tsc, "--module", "node16", "index.ts", "types.ts"], consumer);
  run(
    [
      ...tsc,
      "--module",
      "esnext",
      "--moduleResolution",
      "bundler",
      "bundler.mts",
    ],
    consumer,
  );
  run([process.execPath, "--no-install", "index.ts"], consumer);
  run([process.execPath, "--no-install", "esm.mjs"], consumer);
  run([process.execPath, "--no-install", "lazy.cjs"], consumer);

  // Check the installed skill and the license notices in the tarball.
  const installed = join(consumer, "node_modules", "@tevm", "chains");
  for (const path of [
    "skills/tevm-chains/SKILL.md",
    "LICENSE",
    "LICENSE.chainlist",
    "LICENSE.ethereum-lists",
  ]) {
    const shipped = Bun.file(join(installed, path));
    if (!(await shipped.exists()))
      throw new Error(`Package is missing ${path}`);
    if ((await shipped.text()) !== (await Bun.file(join(root, path)).text())) {
      throw new Error(`Packaged file differs from source: ${path}`);
    }
  }
  console.log("Packed npm package declarations, runtime and assets passed");
} finally {
  await rm(consumer, { recursive: true, force: true });
}
