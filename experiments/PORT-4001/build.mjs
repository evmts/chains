// node build.mjs <repo root> <output directory>
// Builds variants B and C from the shipped module.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";
import { crc32 } from "./atlas.mjs";
import { DEPRECATED, RED_FLAG, TESTNET } from "./resolve.mjs";

const PER_BLOCK = Number(process.env.PER_BLOCK ?? 16);

const isTestnet = (chain) =>
  chain.testnet === true ||
  chain.isTestnet === true ||
  /test|devnet|sepolia|goerli|holesky|hoodi/i.test(
    `${chain.name} ${chain.title ?? ""} ${chain.network ?? ""}`,
  );

const deflate = (value) => {
  const raw = Buffer.from(JSON.stringify(value));
  return { raw, crc: crc32(raw), packed: deflateRawSync(raw, { level: 9 }) };
};

export function columns(chains) {
  return {
    names: chains.map((c) => c.name),
    shorts: chains.map((c) => c.shortName),
    symbols: chains.map((c) => c.nativeCurrency.symbol),
    decimals: chains.map((c) => c.nativeCurrency.decimals),
    flags: chains.map(
      (c) =>
        (isTestnet(c) ? TESTNET : 0) |
        (c.status === "deprecated" ? DEPRECATED : 0) |
        (c.redFlags?.length ? RED_FLAG : 0),
    ),
    rpcs: chains.map((c) => c.rpc.length),
  };
}

export function encodeAtlas(chains, perBlock = PER_BLOCK) {
  const blocks = [];
  for (let i = 0; i < chains.length; i += perBlock)
    blocks.push(deflate(chains.slice(i, i + perBlock)));
  const core = deflate({
    perBlock,
    ids: chains.map((c, i) => c.chainId - (i ? chains[i - 1].chainId : 0)),
    ...columns(chains),
    lengths: blocks.map((b) => b.packed.length),
    crcs: blocks.map((b) => b.crc),
  });
  const header = Buffer.alloc(12);
  header.write("ATL1", "latin1");
  header.writeUInt32LE(core.raw.length, 4);
  header.writeUInt32LE(core.crc, 8);
  return {
    core: Buffer.concat([header, core.packed]),
    detail: Buffer.concat(blocks.map((b) => b.packed)),
  };
}

// Marks the only two module-level calls in the shipped file as pure, which lets
// a bundler drop the registry when nothing reads it.
export function annotate(source) {
  const from =
    "export const chainById = Object.fromEntries(allChains.map((chain) => [chain.chainId, chain]));";
  if (source.split(from).length !== 2)
    throw new Error("chainById initializer not found exactly once");
  return source.replace(
    from,
    "export const chainById = /* @__PURE__ */ Object.fromEntries(/* @__PURE__ */ allChains.map((chain) => [chain.chainId, chain]));",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [repo, out] = process.argv.slice(2);
  if (!repo || !out) throw new Error("Usage: node build.mjs <repo root> <out>");
  const shipped = resolve(repo, "src/chains.js");
  const { allChains } = await import(pathToFileURL(shipped).href);
  mkdirSync(join(out, "chain"), { recursive: true });
  writeFileSync(join(out, "package.json"), '{"type":"module"}\n');
  writeFileSync(
    join(out, "chains.pure.js"),
    annotate(readFileSync(shipped, "utf8")),
  );
  writeFileSync(
    join(out, "index.json"),
    JSON.stringify({ ids: allChains.map((c) => c.chainId), ...columns(allChains) }),
  );
  for (const chain of allChains)
    writeFileSync(join(out, `chain/${chain.chainId}.json`), JSON.stringify(chain));
  const atlas = encodeAtlas(allChains);
  writeFileSync(join(out, "atlas.core.bin"), atlas.core);
  writeFileSync(join(out, "atlas.detail.bin"), atlas.detail);
  console.log(
    `${allChains.length} chains, core ${atlas.core.length} B, detail ${atlas.detail.length} B`,
  );
}
