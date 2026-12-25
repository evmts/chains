// From the repository root:
//   bun install --frozen-lockfile
//   (cd formal && lake build) && (cd experiments/PORT-4070/lean && lake build)
//   bun test ./experiments/PORT-4070/pack.test.ts
//   bun experiments/PORT-4070/demo.ts
//   bun experiments/PORT-4070/bench.ts 5
// Four mirrors, three of them broken in different ways, and one pinned hash.
import { buildPack } from "./build-pack";
import { memorySource, openRegistry } from "./client.js";
import { loadRegistry } from "./registry";

const { chains } = await loadRegistry();
const good = buildPack(chains);
const outdated = buildPack(chains.filter((c) => c.chainId !== 8453));
const wrong = buildPack(
  chains.map((c) =>
    c.chainId === 8453 ? { ...c, rpc: ["https://wrong.example"] } : c,
  ),
);
const down = async () => {
  throw new Error("offline");
};
const pin = { root: good.root, manifestBytes: good.manifestLength };
const broken = [down, memorySource(outdated.bytes), memorySource(wrong.bytes)];

const registry = openRegistry({
  ...pin,
  sources: [...broken, memorySource(good.bytes)],
});
const base = await registry.getChainById(8453);
console.log("root       ", good.root);
console.log("8453       ", base.name, base.nativeCurrency.symbol, base.rpc[0]);
console.log(
  "8452       ",
  await registry.getChainById(8452),
  "(verified miss)",
);
await openRegistry({ ...pin, sources: broken })
  .getChainById(8453)
  .catch((error: Error) => console.log("only broken", error.message));
