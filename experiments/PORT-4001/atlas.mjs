// Reader for the atlas format. No dependencies; needs fetch and
// DecompressionStream (current browsers, Node 18+, Deno).
//
// core:   "ATL1" | u32 raw length | u32 crc32(raw) | deflate-raw(JSON columns)
// detail: deflate-raw(JSON records) blocks, addressed by the directory in core
//
// The checksums catch truncation, corruption and a core/detail version mix-up.
// They are not a defence against a hostile server.

import { createResolver, DEPRECATED, RED_FLAG, TESTNET } from "./resolve.mjs";

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    crc = TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function inflate(bytes) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unpack(bytes, crc, what) {
  let raw;
  try {
    raw = await inflate(bytes);
  } catch (cause) {
    throw new Error(`atlas: ${what} is corrupt`, { cause });
  }
  if (crc32(raw) !== crc) throw new Error(`atlas: ${what} failed its checksum`);
  return raw;
}

export async function openAtlas(source) {
  const file = await source.core();
  if (file.length < 12 || String.fromCharCode(...file.subarray(0, 4)) !== "ATL1")
    throw new Error("atlas: not an ATL1 core file");
  const view = new DataView(file.buffer, file.byteOffset, 12);
  const raw = await unpack(file.subarray(12), view.getUint32(8, true), "core");
  if (raw.length !== view.getUint32(4, true))
    throw new Error("atlas: core has the wrong length");
  const core = JSON.parse(new TextDecoder().decode(raw));

  let id = 0;
  const ids = core.ids.map((delta) => (id += delta));
  const rowById = new Map(ids.map((id, i) => [id, i]));
  const offsets = [0];
  for (const length of core.lengths) offsets.push(offsets.at(-1) + length);
  const blocks = new Map();
  let find;

  function block(n) {
    let pending = blocks.get(n);
    if (!pending) {
      pending = source
        .detail(offsets[n], offsets[n + 1])
        .then((bytes) => unpack(bytes, core.crcs[n], `detail block ${n}`))
        .then((raw) => JSON.parse(new TextDecoder().decode(raw)));
      blocks.set(n, pending);
      // A failed load must not be cached, or one dropped request is permanent.
      pending.catch(() => blocks.delete(n));
    }
    return pending;
  }

  return {
    size: ids.length,
    ids,
    /** Identity for an ID, synchronously and without a further request. */
    identify(chainId) {
      const i = rowById.get(chainId);
      if (i === undefined) return undefined;
      return {
        chainId,
        name: core.names[i],
        shortName: core.shorts[i],
        symbol: core.symbols[i],
        decimals: core.decimals[i],
        testnet: (core.flags[i] & TESTNET) !== 0,
        deprecated: (core.flags[i] & DEPRECATED) !== 0,
        redFlag: (core.flags[i] & RED_FLAG) !== 0,
      };
    },
    /** The full upstream record: RPC URLs, explorers, faucets and the rest. */
    async chain(chainId) {
      const i = rowById.get(chainId);
      if (i === undefined) return undefined;
      return (await block(Math.floor(i / core.perBlock)))[i % core.perBlock];
    },
    /** Ranked chain IDs for a name, short name, symbol, ID or near miss. */
    find(text, options) {
      find ??= createResolver({ ...core, ids });
      return find(text, options);
    },
  };
}

/** Reads both files over HTTP, with Range requests for the detail file. */
export function httpSource(base, fetcher = fetch) {
  return {
    async core() {
      const response = await fetcher(new URL("atlas.core.bin", base));
      if (!response.ok) throw new Error(`atlas: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    async detail(start, end) {
      const response = await fetcher(new URL("atlas.detail.bin", base), {
        headers: { range: `bytes=${start}-${end - 1}` },
      });
      if (!response.ok) throw new Error(`atlas: HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      // A host may ignore Range and answer 200 with the whole file.
      return response.status === 206 ? bytes : bytes.subarray(start, end);
    },
  };
}
