// Loads the merged registry straight from data/*.json with the repository's own
// parser, independently of the generated src/chains.*.
import { join } from "node:path";
import { type ChainData, parseSnapshot } from "../../scripts/chainlist";

const data = join(import.meta.dir, "../../data");

export async function loadRegistry(): Promise<{
  chains: ChainData[];
  revisions: string[];
}> {
  const byId = new Map<number, ChainData>();
  const revisions: string[] = [];
  // Lowest precedence first, as in scripts/generate.ts.
  for (const file of [
    "compatibility.json",
    "ethereum-lists.json",
    "chainlist.json",
  ]) {
    const layer = parseSnapshot(await Bun.file(join(data, file)).json());
    revisions.push(layer.revision);
    for (const chain of layer.chains) byId.set(chain.chainId, chain);
  }
  const chains = [...byId.values()].sort((a, b) => a.chainId - b.chainId);
  return { chains, revisions };
}
