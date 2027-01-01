// Time and bytes from "nothing cached" to N answers, over a simulated link.
//   bun bench.ts [samples]
// Each sample is a fresh Node process fetching over real localhost HTTP. The server
// adds one RTT per request and serializes bodies at the given bandwidth. TCP/TLS
// setup, common to all variants, is not simulated.
//   today     minified shipped module, brotli 11, evaluated, then lookups
//   json      best single-file change to the current stack: the same data as one
//             JSON.parse string, brotli 11
//   files     best cheap change: one unverified brotli JSON file per chain
//   pack      this experiment, verified against a pinned root
//   pack+m    the same, with the 4 kB manifest carried by the app (not in the bytes
//             shown) so that a lookup needs one round trip
// "today" and "json" answer later lookups with no network. So does "pack" for
// pages it already holds.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { allChains } from "../../index";
import { buildPack } from "./build-pack";
import { loadRegistry } from "./registry";

const SAMPLES = Number(process.argv[2] ?? "9");
const here = import.meta.dir;
const dir = await mkdtemp(join(tmpdir(), "port-4070-bench-"));

async function bundle(source: string, name: string, format: "iife" | "esm") {
  const entry = join(dir, `${name}-entry.js`);
  await Bun.write(entry, source);
  const result = await Bun.build({
    entrypoints: [entry],
    minify: true,
    format,
  });
  return new Uint8Array(await result.outputs[0]!.arrayBuffer());
}
const text = (value: string) => new TextEncoder().encode(value);
const { chains } = await loadRegistry();
const pack = buildPack(chains);

const today = await bundle(
  `import { getChainById } from ${JSON.stringify(join(here, "../../src/chains.js"))};
   globalThis.lookup = getChainById;`,
  "today",
  "iife",
);
const json = text(
  `const m=new Map(JSON.parse(${JSON.stringify(JSON.stringify(chains))}).map(c=>[c.chainId,c]));globalThis.lookup=i=>m.get(i);`,
);
const client = await bundle(
  `export { httpSource, openRegistry } from ${JSON.stringify(join(here, "client.js"))};`,
  "client",
  "esm",
);
await Bun.write(join(dir, "client.mjs"), client);
await Bun.write(
  join(dir, "manifest"),
  pack.bytes.slice(8, 8 + pack.manifestLength),
);
const brotli = new Map([
  ["/today", brotliCompressSync(today)],
  ["/json", brotliCompressSync(json)],
]);
for (const chain of chains)
  brotli.set(
    `/files/${chain.chainId}`,
    brotliCompressSync(JSON.stringify(chain)),
  );

let link = { rttMs: 0, bytesPerMs: Infinity };
let free = 0;
let sent = 0;
let requests = 0;
async function deliver(body: Uint8Array, init: ResponseInit) {
  sent += body.length;
  requests++;
  const start = Math.max(performance.now() + link.rttMs, free);
  free = start + body.length / link.bytesPerMs;
  await Bun.sleep(free - performance.now());
  return new Response(body as BodyInit, init);
}
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/pack") {
      const m = /bytes=(\d+)-(\d+)/.exec(request.headers.get("range")!)!;
      return deliver(pack.bytes.slice(Number(m[1]), Number(m[2]) + 1), {
        status: 206,
      });
    }
    const body = brotli.get(pathname);
    return body
      ? deliver(body, { headers: { "content-encoding": "br" } })
      : deliver(new Uint8Array(), { status: 404 });
  },
});

await Bun.write(
  join(dir, "worker.mjs"),
  `import { readFileSync } from "node:fs";
   import { runInThisContext } from "node:vm";
   import { httpSource, openRegistry } from "./client.mjs";
   const [variant, origin, idList, root, manifestBytes] = process.argv.slice(2);
   const ids = idList.split(",").map(Number);
   await fetch(origin + "warm").then((r) => r.arrayBuffer()); // open the connection
   const t0 = performance.now();
   let answers;
   if (variant.startsWith("pack")) {
     const manifest = variant === "pack+m" ? new Uint8Array(readFileSync(new URL("manifest", import.meta.url))) : undefined;
     const registry = openRegistry({ manifest, root, manifestBytes: +manifestBytes, sources: [httpSource(origin + "pack")] });
     answers = await Promise.all(ids.map(registry.getChainById));
   } else if (variant === "files") {
     answers = await Promise.all(ids.map(async (id) => {
       const r = await fetch(origin + "files/" + id);
       return r.ok ? r.json() : (await r.arrayBuffer(), undefined);
     }));
   } else {
     runInThisContext(await (await fetch(origin + variant)).text());
     answers = ids.map((id) => globalThis.lookup(id));
   }
   console.log(JSON.stringify({ ms: performance.now() - t0, got: answers.map((a) => a?.name ?? null) }));`,
);

const byId = new Map(allChains.map((c) => [c.chainId, c.name]));
const spread = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      allChains[Math.floor(((i + 0.5) * allChains.length) / n)]!.chainId,
  );
const workloads: [string, number[]][] = [
  ["1 chain", [8453]],
  ["1 unknown ID", [8452]],
  ["10 popular", [1, 10, 56, 100, 137, 8453, 42161, 43114, 59144, 534352]],
  ["50 spread", spread(50)],
  ["all 3,262", spread(allChains.length)],
];
const links: [string, typeof link][] = [
  ["slow 3G (400 ms, 400 kbit/s)", { rttMs: 400, bytesPerMs: 50 }],
  ["4G (60 ms, 9 Mbit/s)", { rttMs: 60, bytesPerMs: 1125 }],
  ["high RTT (300 ms, 50 Mbit/s)", { rttMs: 300, bytesPerMs: 6250 }],
  ["broadband (15 ms, 100 Mbit/s)", { rttMs: 15, bytesPerMs: 12500 }],
];
const variants = ["today", "json", "files", "pack", "pack+m"];

console.log(
  `client ${client.length} B minified, ${brotliCompressSync(client).length} B brotli; ` +
    `today ${brotli.get("/today")!.length} B, json ${brotli.get("/json")!.length} B, pack ${pack.bytes.length} B; ` +
    `${SAMPLES} samples, median [min-max] ms`,
);
for (const [linkName, profile] of links) {
  console.log(`\n${linkName}`);
  for (const [name, ids] of workloads) {
    const cells: string[] = [];
    const times = new Map(variants.map((v) => [v, [] as number[]]));
    const cost = new Map<string, string>();
    for (let s = 0; s < SAMPLES; s++) {
      for (let v = 0; v < variants.length; v++) {
        const variant = variants[(v + s) % variants.length]!; // rotate order
        if (variant === "files" && ids.length > 50) continue;
        link = profile;
        free = sent = requests = 0;
        const child = Bun.spawn(
          [
            "node",
            join(dir, "worker.mjs"),
            variant,
            server.url.href,
            ids.join(","),
            pack.root,
            String(pack.manifestLength),
          ],
          { stdout: "pipe", stderr: "inherit" },
        );
        const { ms, got } = JSON.parse(await new Response(child.stdout).text());
        ids.forEach((id, i) => {
          if (got[i] !== (byId.get(id) ?? null))
            throw new Error(`${variant} answered ${id} with ${got[i]}`);
        });
        times.get(variant)!.push(ms);
        cost.set(variant, `${(sent / 1000).toFixed(1)} kB/${requests - 1} req`);
      }
    }
    for (const variant of variants) {
      const t = times.get(variant)!.sort((a, b) => a - b);
      cells.push(
        t.length
          ? `${variant} ${t[t.length >> 1]!.toFixed(0)} [${t[0]!.toFixed(0)}-${t.at(-1)!.toFixed(0)}] ${cost.get(variant)}`
          : `${variant} not run`,
      );
    }
    console.log(`  ${name.padEnd(13)} ${cells.join(" | ")}`);
  }
}
server.stop(true);
