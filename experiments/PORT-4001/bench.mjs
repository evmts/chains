// node bench.mjs <repo root> <build output> <bundler dir> [rounds]
// Prints JSON. <bundler dir> has esbuild and rollup in node_modules.
// CHROME names the browser binary (default google-chrome).
//
// Each browser sample is a new page with the cache off. A page stops the clock
// when it holds the full record, and the answer is checked against the shipped
// registry. Variants are interleaved within every round.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const [repoArg, outArg, bundlerArg, roundsArg = "15"] = process.argv.slice(2);
const [repo, out, bundlers] = [repoArg, outArg, bundlerArg].map((p) => resolve(p));
const rounds = Number(roundsArg);
const here = fileURLToPath(new URL(".", import.meta.url));
const load = (name) =>
  import(
    pathToFileURL(createRequire(join(bundlers, "x.js")).resolve(name)).href
  );
const esbuild = await load("esbuild");
const { rollup } = await load("rollup");
const shipped = join(repo, "src/chains.js");
const { getChainById } = await import(pathToFileURL(shipped).href);

const br = (bytes) =>
  brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24 },
  });
const sizes = (bytes) => ({
  raw: bytes.length,
  gzip: gzipSync(bytes, { level: 9 }).length,
  brotli: br(bytes).length,
});

// 1. What one imported constant costs, per bundler.
const pages = join(out, "pages");
mkdirSync(pages, { recursive: true });
const entry = (name, code) => {
  const path = join(pages, `${name}.entry.js`);
  writeFileSync(path, code);
  return path;
};
const bundle = async (path) => {
  const result = await esbuild.build({
    entryPoints: [path], bundle: true, minify: true, format: "esm", write: false,
  });
  return Buffer.from(result.outputFiles[0].contents);
};
const constant = {};
for (const [variant, file] of [["A", shipped], ["B", join(out, "chains.pure.js")]]) {
  const path = entry(
    `constant.${variant}`,
    `import { CHAIN_ID_BASE8453 } from ${JSON.stringify(file)};\nglobalThis.id = CHAIN_ID_BASE8453;\n`,
  );
  const graph = await rollup({ input: path });
  const { output } = await graph.generate({ format: "es" });
  const minified = await esbuild.transform(output[0].code, { minify: true, format: "esm" });
  constant[variant] = {
    esbuild: sizes(await bundle(path)),
    rollup: sizes(Buffer.from(minified.code)),
  };
}

// 2. Pages for the lookup and search tasks.
const done = `const finish = (chain) => { globalThis.answer = JSON.stringify(chain); globalThis.ms = performance.now(); };`;
const atlas = JSON.stringify(join(here, "atlas.mjs"));
const resolver = JSON.stringify(join(here, "resolve.mjs"));
const json = `const get = async (path) => (await fetch(path)).json();`;
const sources = {
  "id.A": `import { getChainById } from ${JSON.stringify(shipped)}; ${done} finish(getChainById(8453));`,
  "id.B": `${done} ${json} finish(await get("/chain/8453.json"));`,
  "id.C": `import { httpSource, openAtlas } from ${atlas}; ${done} const atlas = await openAtlas(httpSource(location.origin)); finish(await atlas.chain(8453));`,
  "name.A": `import { allChains } from ${JSON.stringify(shipped)}; ${done} finish(allChains.filter((c) => /arbitrum one/i.test(c.name))[0]);`,
  "name.B": `import { createResolver } from ${resolver}; ${done} ${json} const find = createResolver(await get("/index.json")); finish(await get("/chain/" + find("arbitrum one").matches[0] + ".json"));`,
  "name.C": `import { httpSource, openAtlas } from ${atlas}; ${done} const atlas = await openAtlas(httpSource(location.origin)); finish(await atlas.chain(atlas.find("arbitrum one").matches[0]));`,
};
const served = new Map();
const put = (path, type, body, compress = true) =>
  served.set(path, { type, body: compress ? br(body) : body, compress });
for (const [name, code] of Object.entries(sources)) {
  put(`/${name}.js`, "text/javascript", await bundle(entry(name, code)));
  put(`/${name}.html`, "text/html", Buffer.from(
    `<!doctype html><meta charset=utf-8><link rel=icon href=data:,><script type=module src=/${name}.js></script>`,
  ));
}
put("/index.json", "application/json", readFileSync(join(out, "index.json")));
for (const id of [8453, 42161])
  put(`/chain/${id}.json`, "application/json", readFileSync(join(out, `chain/${id}.json`)));
for (const part of ["core", "detail"])
  put(`/atlas.${part}.bin`, "application/octet-stream", readFileSync(join(out, `atlas.${part}.bin`)), false);

let wire = 0;
let requests = 0;
const server = createServer((request, response) => {
  const file = served.get(new URL(request.url, "http://x").pathname);
  if (!file) return response.writeHead(404).end();
  const range = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? "");
  const body = range ? file.body.subarray(+range[1], +range[2] + 1) : file.body;
  wire += body.length;
  requests++;
  response
    .writeHead(range ? 206 : 200, {
      "content-type": file.type,
      "content-length": body.length,
      ...(file.compress ? { "content-encoding": "br" } : {}),
    })
    .end(body);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const origin = `http://127.0.0.1:${server.address().port}`;

// 3. Drive Chrome over its debugging protocol.
const chrome = spawn(process.env.CHROME ?? "google-chrome", [
  "--headless=new", "--no-sandbox", "--no-proxy-server", "--disable-gpu",
  "--no-first-run", "--disable-background-networking", "--disable-component-update",
  "--remote-debugging-port=0",
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "atlas-chrome-"))}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });
const endpoint = await new Promise((found, fail) => {
  let log = "";
  chrome.stderr.on("data", (chunk) => {
    log += chunk;
    const match = /listening on (ws:\S+)/.exec(log);
    if (match) found(match[1]);
  });
  chrome.on("exit", () => fail(new Error(`Chrome exited\n${log}`)));
});
const socket = new WebSocket(endpoint);
await new Promise((open) => (socket.onopen = open));
const waiting = new Map();
let sequence = 0;
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  const pending = waiting.get(message.id);
  if (!pending) return;
  waiting.delete(message.id);
  if (message.error) pending.fail(new Error(message.error.message));
  else pending.ok(message.result);
};
const call = (method, params = {}, sessionId) =>
  new Promise((ok, fail) => {
    waiting.set(++sequence, { ok, fail });
    socket.send(JSON.stringify({ id: sequence, method, params, sessionId }));
  });

const profiles = {
  local: null,
  slow4g: { latency: 150, bytesPerSecond: 1.6e6 / 8, cpu: 4 },
};
async function visit(name, profile) {
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  await call("Network.enable", {}, sessionId);
  await call("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
  if (profile) {
    await call("Network.emulateNetworkConditions", {
      offline: false, latency: profile.latency,
      downloadThroughput: profile.bytesPerSecond, uploadThroughput: profile.bytesPerSecond,
    }, sessionId);
    await call("Emulation.setCPUThrottlingRate", { rate: profile.cpu }, sessionId);
  }
  wire = requests = 0;
  await call("Page.navigate", { url: `${origin}/${name}.html` }, sessionId);
  const deadline = Date.now() + 30_000;
  for (;;) {
    const { result } = await call("Runtime.evaluate", {
      expression: "globalThis.ms && [ms, answer]", returnByValue: true,
    }, sessionId);
    if (result.value) {
      const [ms, answer] = result.value;
      const want = JSON.stringify(getChainById(name.startsWith("id") ? 8453 : 42161));
      if (answer !== want) throw new Error(`${name} returned a wrong record`);
      await call("Target.closeTarget", { targetId });
      return { ms, wire, requests };
    }
    if (Date.now() > deadline) throw new Error(`${name} timed out`);
    await new Promise((tick) => setTimeout(tick, 10));
  }
}

const browser = {};
for (const [profileName, profile] of Object.entries(profiles)) {
  const names = Object.keys(sources);
  const samples = Object.fromEntries(names.map((name) => [name, []]));
  for (const name of names) await visit(name, profile); // discarded warmup
  for (let round = 0; round < rounds; round++)
    for (let k = 0; k < names.length; k++) {
      const name = names[(k + round) % names.length];
      samples[name].push(await visit(name, profile));
    }
  browser[profileName] = Object.fromEntries(
    names.map((name) => {
      const ms = samples[name].map((s) => s.ms).sort((a, b) => a - b);
      return [name, {
        wireBytes: samples[name][0].wire,
        requests: samples[name][0].requests,
        medianMs: +ms[Math.floor(ms.length / 2)].toFixed(1),
        minMs: +ms[0].toFixed(1),
        maxMs: +ms.at(-1).toFixed(1),
      }];
    }),
  );
}
socket.close();
chrome.removeAllListeners("exit");
chrome.kill();
server.closeAllConnections();
server.close();
console.log(JSON.stringify({ rounds, constant, browser }, null, 1));
