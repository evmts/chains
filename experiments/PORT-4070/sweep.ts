// Page-size sweep: cold first-lookup cost against whole-pack size.
import { buildPack } from "./build-pack";
import { loadRegistry } from "./registry";
const { chains } = await loadRegistry();
console.log(
  "page target | pages | manifest | mean page (per chain) | cold total | pack",
);
for (const target of [4096, 8192, 16384, 32768, 65536, 131072]) {
  const pack = buildPack(chains, target);
  const view = new DataView(pack.bytes.buffer, 8);
  let sum = 0;
  pack.pages.forEach((p, i) => {
    sum += view.getUint32(4 + 48 * i + 12, true) * p.chains.length;
  });
  const mean = Math.round(sum / chains.length);
  console.log(
    target,
    pack.pages.length,
    pack.manifestLength,
    mean,
    pack.manifestLength + mean,
    pack.bytes.length,
  );
}
