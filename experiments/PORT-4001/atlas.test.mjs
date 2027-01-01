// REPO=<repo root> node --test atlas.test.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { crc32, httpSource, openAtlas } from "./atlas.mjs";
import { annotate, encodeAtlas } from "./build.mjs";
import { distance, normalize } from "./resolve.mjs";

const shipped = resolve(process.env.REPO ?? ".", "src/chains.js");
const { allChains, getChainById } = await import(pathToFileURL(shipped).href);
const files = encodeAtlas(allChains);

const memory = ({ core, detail } = files) => ({
  core: async () => new Uint8Array(core),
  detail: async (start, end) => new Uint8Array(detail.subarray(start, end)),
});

async function serve(handler, run) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    return await run(`http://127.0.0.1:${server.address().port}/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

function send(request, response, { ranges = true } = {}) {
  const body = request.url.endsWith("core.bin") ? files.core : files.detail;
  const range = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? "");
  if (range && ranges)
    response.writeHead(206).end(body.subarray(+range[1], +range[2] + 1));
  else response.writeHead(200).end(body);
}

test("every record and identity equals the shipped registry", async () => {
  const atlas = await openAtlas(memory());
  assert.equal(atlas.size, allChains.length);
  for (const chain of allChains) {
    assert.deepStrictEqual(await atlas.chain(chain.chainId), chain);
    const identity = atlas.identify(chain.chainId);
    assert.equal(identity.name, chain.name);
    assert.equal(identity.symbol, chain.nativeCurrency.symbol);
    assert.equal(identity.decimals, chain.nativeCurrency.decimals);
  }
});

test("invalid and unknown IDs miss, as in getChainById", async () => {
  const atlas = await openAtlas(memory());
  const probes = [0, -1, 1.5, NaN, Infinity, 2 ** 53, "1", null, undefined];
  for (const chain of allChains) probes.push(chain.chainId + 1);
  for (const id of probes) {
    const want = getChainById(id);
    assert.deepStrictEqual(await atlas.chain(id), want);
    assert.equal(atlas.identify(id)?.chainId, want?.chainId);
  }
});

test("corrupt, truncated and foreign core files are rejected", async () => {
  for (let at = 0; at < files.core.length; at += 997) {
    const core = Buffer.from(files.core);
    core[at] ^= 0x40;
    await assert.rejects(openAtlas(memory({ ...files, core })), /atlas:/);
  }
  for (const length of [0, 4, 11, 12, 5000, files.core.length - 1])
    await assert.rejects(
      openAtlas(memory({ ...files, core: files.core.subarray(0, length) })),
      /atlas:/,
    );
  const html = Buffer.from("<!doctype html><title>Not found</title>");
  await assert.rejects(openAtlas(memory({ ...files, core: html })), /not an ATL1/);
});

test("a detail file from another build is rejected, not misread", async () => {
  const other = encodeAtlas(
    allChains.map((c) => (c.chainId === 1 ? { ...c, name: "Changed" } : c)),
  );
  const atlas = await openAtlas(memory({ ...files, detail: other.detail }));
  await assert.rejects(atlas.chain(1), /atlas: detail block 0/);
  assert.equal(atlas.identify(1).name, "Ethereum Mainnet");
});

test("works over HTTP with and without Range support", async () => {
  for (const ranges of [true, false])
    await serve(
      (request, response) => send(request, response, { ranges }),
      async (base) => {
        const atlas = await openAtlas(httpSource(base));
        assert.deepStrictEqual(await atlas.chain(8453), getChainById(8453));
      },
    );
});

test("a failed detail request is retried and does not break the core", async () => {
  let failures = 1;
  await serve(
    (request, response) => {
      if (request.url.endsWith("detail.bin") && failures-- > 0)
        response.writeHead(503).end();
      else send(request, response);
    },
    async (base) => {
      const atlas = await openAtlas(httpSource(base));
      await assert.rejects(atlas.chain(10), /HTTP 503/);
      assert.equal(atlas.identify(10).name, "OP Mainnet");
      assert.deepStrictEqual(await atlas.chain(10), getChainById(10));
    },
  );
});

test("concurrent lookups in one block share one request", async () => {
  let reads = 0;
  const source = memory();
  const atlas = await openAtlas({
    core: source.core,
    detail: (...range) => (reads++, source.detail(...range)),
  });
  await Promise.all([1, 2, 3, 4].map((id) => atlas.chain(id)));
  assert.equal(reads, 1);
});

test("search handles IDs, typos, ties, noise and hostile input", async () => {
  const { find } = await openAtlas(memory());
  assert.deepEqual(find("8453").matches, [8453]);
  assert.deepEqual(find("99999999999999999999").matches, []);
  assert.equal(find("arbitrun one").matches[0], 42161);
  assert.equal(find("ＢＡＳＥ").matches[0], 8453);
  const twins = find("starchain");
  assert.deepEqual(new Set(twins.matches.slice(0, 2)), new Set([1578, 202308]));
  for (const noise of ["", "   ", "()[]\\.*+?", "qzxjvkwqpf"])
    assert.deepEqual(find(noise).matches, [], noise);
  // Normalizes to the ordinary word "proto"; it must match names, not Object.
  for (const id of find("__proto__").matches)
    assert.match(normalize(getChainById(id).name), /\bproto/);
  assert.ok(find("a ".repeat(5000)).matches.length <= 5);
});

test("primitives match known values", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.equal(distance("sepolia", "sepoila", 2), 1);
  assert.equal(distance("kitten", "sitting", 3), 3);
  assert.equal(distance("base", "polygon", 2), 3);
  assert.equal(normalize("  Pólygon—zkEVM "), "polygon zkevm");
});

test("annotation changes only the two pure marks", () => {
  const source = readFileSync(shipped, "utf8");
  assert.equal(annotate(source).replaceAll("/* @__PURE__ */ ", ""), source);
  assert.throws(() => annotate("export {}"), /not found/);
});
