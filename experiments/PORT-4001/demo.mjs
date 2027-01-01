// node demo.mjs <build output> <text...>
// Example: node demo.mjs out arbitrun one

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openAtlas } from "./atlas.mjs";

const [out, ...words] = process.argv.slice(2);
if (!out || !words.length)
  throw new Error("Usage: node demo.mjs <build output> <text...>");
let detailBytes = 0;
const read = (name) => new Uint8Array(readFileSync(join(out, name)));
const atlas = await openAtlas({
  core: async () => read("atlas.core.bin"),
  detail: async (start, end) => {
    detailBytes += end - start;
    return read("atlas.detail.bin").subarray(start, end);
  },
});
const { matches, ambiguous } = atlas.find(words.join(" "));
for (const id of matches) {
  const { name, symbol, testnet, deprecated } = atlas.identify(id);
  const notes = [testnet && "testnet", deprecated && "deprecated"].filter(Boolean);
  console.log(`${id}\t${name}\t${symbol}\t${notes.join(", ")}`);
}
if (!matches.length) console.log("No match");
if (ambiguous) console.log("Ambiguous: ask the user which one they mean");
if (matches.length) {
  const { rpc, explorers } = await atlas.chain(matches[0]);
  console.log(`rpc ${rpc[0] ?? "none"}  explorer ${explorers?.[0]?.url ?? "none"}`);
  console.log(`${detailBytes} detail bytes read`);
}
