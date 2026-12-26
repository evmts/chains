import { withWriter } from "./publish";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeEthereumListsEntry, parseSnapshot } from "./chainlist";

const revision = Bun.argv[2];
if (!revision || !/^[a-f0-9]{40}$/.test(revision)) {
  throw new Error(
    "Usage: bun run update-ethereum-lists <full ethereum-lists/chains commit SHA>",
  );
}

const response = await fetch(
  `https://codeload.github.com/ethereum-lists/chains/tar.gz/${revision}`,
  {
    signal: AbortSignal.timeout(60_000),
  },
);
if (!response.ok)
  throw new Error(`ethereum-lists download failed: HTTP ${response.status}`);

let outputs: Record<string, string>;
let count: number;
const scratch = await mkdtemp(join(tmpdir(), "ethereum-lists-source-"));
try {
  const prefix = `chains-${revision}`;
  const extract = Bun.spawnSync(
    [
      "tar",
      "-xz",
      "--strip-components=1",
      "-C",
      scratch,
      `${prefix}/_data/chains`,
      `${prefix}/LICENSE`,
    ],
    {
      stdin: new DataView(await response.arrayBuffer()),
      stderr: "inherit",
    },
  );
  if (extract.exitCode !== 0)
    throw new Error("Cannot extract the ethereum-lists archive");

  const registry = join(scratch, "_data/chains");
  const files = (await readdir(registry)).filter((file) =>
    /^eip155-\d+\.json$/.test(file),
  );
  const chains = await Promise.all(
    files.map(async (file) => {
      try {
        return normalizeEthereumListsEntry(
          await Bun.file(join(registry, file)).json(),
          file,
        );
      } catch (error) {
        throw new Error(`Cannot read ${file}`, { cause: error });
      }
    }),
  );
  chains.sort((left, right) => left.chainId - right.chainId);
  const snapshot = parseSnapshot({ revision, chains });
  const license = await Bun.file(join(scratch, "LICENSE")).text();
  count = chains.length;
  outputs = {
    "LICENSE.ethereum-lists": license,
    "data/ethereum-lists.json": `${JSON.stringify(snapshot, null, 2)}\n`,
  };
} finally {
  await rm(scratch, { recursive: true, force: true });
}
await withWriter(join(import.meta.dir, ".."), async (publish) => {
  publish(outputs);
});
console.log(`Recorded ${count} ethereum-lists entries from ${revision}`);
