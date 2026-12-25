// The shipped package is the reference; the pack is built from data/*.json.
import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allChains, getChainById } from "../../index";
import { buildPack, encodePages, type Pack } from "./build-pack";
import { httpSource, memorySource, openRegistry } from "./client.js";
import { loadRegistry } from "./registry";

const { chains } = await loadRegistry();
const pack = buildPack(chains);
const pin = { root: pack.root, manifestBytes: pack.manifestLength };
const open = (bytes: Uint8Array, trusted = pin) =>
  openRegistry({ ...trusted, sources: [memorySource(bytes)] });

function queries(count: number): number[] {
  const known = allChains.map((c) => c.chainId);
  const out = known.flatMap((id) => [id - 1, id, id + 1]);
  out.push(
    Number.MAX_SAFE_INTEGER,
    ...pack.pages.flatMap((p) => [p.start, p.start + 1]),
  );
  let state = 4070;
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
  while (out.length < count)
    out.push(
      next() % 2
        ? next() % 2_000_000
        : (next() * 2 ** 21 + (next() >>> 11)) % Number.MAX_SAFE_INTEGER,
    );
  return out;
}

test("every field of every answer equals the shipped package", async () => {
  const registry = open(pack.bytes);
  let hits = 0;
  for (const id of queries(50_000)) {
    const actual = await registry.getChainById(id);
    const expected = getChainById(id);
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error(`divergence on ${id}`);
    if (expected) hits++;
  }
  expect(hits).toBeGreaterThanOrEqual(allChains.length);
  for (const id of [0, -1, 1.5, NaN, Infinity, 2 ** 53])
    expect(await registry.getChainById(id)).toBeUndefined();
});

// Republishes the pack with changed records, as a wrong or outdated mirror would:
// it is well formed and self-consistent, only its hashes differ.
function altered(edit: (chain: any) => any[]): Pack {
  return encodePages(
    pack.pages.map((p) => ({ start: p.start, chains: p.chains.flatMap(edit) })),
  );
}
// Bytes a client sees when the manifest is genuine but the pages are not.
function graft(other: Pack): Uint8Array {
  const bytes = new Uint8Array(pack.bytes);
  const good = new DataView(pack.bytes.buffer, 8);
  const bad = new DataView(other.bytes.buffer, 8);
  pack.pages.forEach((_, i) => {
    const at = 4 + 48 * i + 8;
    const [offset, length] = [
      good.getUint32(at, true),
      good.getUint32(at + 4, true),
    ];
    const from = bad.getUint32(at, true);
    bytes.fill(0, offset, offset + length);
    bytes.set(
      other.bytes.subarray(
        from,
        from + Math.min(length, bad.getUint32(at + 4, true)),
      ),
      offset,
    );
  });
  return bytes;
}
const wrongRpc = altered((c) =>
  c.chainId === 8453 ? [{ ...c, rpc: ["https://wrong.example"] }] : [c],
);
const missing = altered((c) => (c.chainId === 8453 ? [] : [c]));
const wrongDecimals = altered((c) =>
  c.chainId === 8453
    ? [{ ...c, nativeCurrency: { ...c.nativeCurrency, decimals: 6 } }]
    : [c],
);
const html = new TextEncoder().encode(
  "<html>Sign in to Wi-Fi</html>".repeat(20_000),
);
const flipped = pack.bytes.map((b) => b ^ 1);

const faults: Record<string, Uint8Array> = {
  "wrong RPC URL": wrongRpc.bytes,
  "wrong RPC URL under the genuine manifest": graft(wrongRpc),
  "record silently missing": missing.bytes,
  "record missing under the genuine manifest": graft(missing),
  "wrong decimals": wrongDecimals.bytes,
  "bit rot": flipped,
  "truncated file": pack.bytes.subarray(0, 6_000),
  "captive portal page with status 200": html,
  "empty body": new Uint8Array(),
};

for (const [name, bytes] of Object.entries(faults)) {
  test(`fault: ${name} is rejected, and a good mirror still answers`, async () => {
    await expect(open(bytes).getChainById(8453)).rejects.toThrow(
      "No source returned",
    );
    const both = openRegistry({
      ...pin,
      sources: [memorySource(bytes), memorySource(pack.bytes)],
    });
    expect(await both.getChainById(8453)).toEqual(getChainById(8453));
    expect(await both.getChainById(8452)).toBeUndefined();
  });
}

test("negative control: without the pinned root the same faults give wrong answers", async () => {
  const pinOf = (p: Pack) => ({
    root: p.root,
    manifestBytes: p.manifestLength,
  });
  const rpc = await open(wrongRpc.bytes, pinOf(wrongRpc)).getChainById(8453);
  expect(rpc.rpc).toEqual(["https://wrong.example"]);
  expect(
    await open(missing.bytes, pinOf(missing)).getChainById(8453),
  ).toBeUndefined();
});

test("negative control: a misplaced record breaks the page-coverage hypothesis", async () => {
  const pages = pack.pages.map((p) => ({
    start: p.start,
    chains: [...p.chains],
  }));
  pages[1]!.chains.push(pages[0]!.chains.pop()!);
  const id = pages[1]!.chains.at(-1)!.chainId;
  const bad = encodePages(pages);
  const trusted = { root: bad.root, manifestBytes: bad.manifestLength };
  // The hash is valid, so only the builder-side check (pack_oracle) catches this.
  expect(await open(bad.bytes, trusted).getChainById(id)).toBeUndefined();
  expect(getChainById(id)).toBeDefined();
});

test("a transient outage rejects, then recovers on the next call", async () => {
  let down = true;
  const good = memorySource(pack.bytes);
  const registry = openRegistry({
    ...pin,
    sources: [
      async (o: number, n: number) => {
        if (down) throw new Error("offline");
        return good(o, n);
      },
    ],
  });
  await expect(registry.getChainById(1)).rejects.toThrow("offline");
  down = false;
  expect((await registry.getChainById(1))?.name).toBe(getChainById(1)!.name);
});

test("a carried manifest saves a round trip and is still checked", async () => {
  const offsets: number[] = [];
  const good = memorySource(pack.bytes);
  const source = async (o: number, n: number) => {
    offsets.push(o);
    return good(o, n);
  };
  const manifest = pack.bytes.slice(8, 8 + pack.manifestLength);
  const registry = openRegistry({ ...pin, manifest, sources: [source] });
  expect(await registry.getChainById(8453)).toEqual(getChainById(8453));
  expect(offsets.length).toBe(1);
  expect(offsets[0]).toBeGreaterThan(8);
  // A corrupt carried copy falls back to the sources.
  const corrupt = manifest.map((b) => b ^ 1);
  const recovered = openRegistry({
    ...pin,
    manifest: corrupt,
    sources: [source],
  });
  expect(await recovered.getChainById(8453)).toEqual(getChainById(8453));
  expect(offsets.length).toBe(3);
});

test("works over HTTP with and without Range support", async () => {
  for (const ranges of [true, false]) {
    let requests = 0;
    using server = Bun.serve({
      port: 0,
      fetch(request) {
        requests++;
        const m = /bytes=(\d+)-(\d+)/.exec(request.headers.get("range") ?? "");
        if (!ranges || !m) return new Response(pack.bytes as BodyInit);
        const body = pack.bytes.slice(Number(m[1]), Number(m[2]) + 1);
        return new Response(body, {
          status: 206,
          headers: {
            "content-range": `bytes ${m[1]}-${m[2]}/${pack.bytes.length}`,
          },
        });
      },
    });
    const registry = openRegistry({
      ...pin,
      sources: [httpSource(server.url.href)],
    });
    expect(await registry.getChainById(8453)).toEqual(getChainById(8453));
    expect(await registry.getChainById(8452)).toBeUndefined();
    expect(requests).toBe(ranges ? 2 : 1);
  }
});

const oracle =
  process.env.PACK_ORACLE ??
  join(import.meta.dir, "lean/.lake/build/bin/pack_oracle");
// Skips, visibly, when the Lean executable has not been built.
test.skipIf(!(await Bun.file(oracle).exists()))(
  "Lean oracle, Go client and shipped package agree byte for byte",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "port-4070-"));
    const tsv = (pages: Pack["pages"]) =>
      pages
        .flatMap((p) => [
          `P\t${p.start}`,
          ...p.chains.map((c) => `R\t${c.chainId}\t${JSON.stringify(c)}`),
        ])
        .join("\n");
    const run = (command: string[]) =>
      Bun.spawnSync(command, { cwd: join(import.meta.dir, "../..") });
    const ids = queries(20_000).filter((id) => id >= 0);
    await Bun.write(join(dir, "queries"), `${ids.join("\n")}\n`);
    await Bun.write(join(dir, "pages"), tsv(pack.pages));
    await Bun.write(join(dir, "pack"), pack.bytes);
    const expected = `${ids
      .map((id) => `${id}\t${JSON.stringify(getChainById(id)) ?? "-"}`)
      .join("\n")}\n`;

    const lean = run([oracle, join(dir, "pages"), join(dir, "queries")]);
    expect(lean.exitCode).toBe(0);
    expect(lean.stdout.toString() === expected).toBe(true);

    const goArgs = (file: string) => [
      "go",
      "run",
      "./experiments/PORT-4070/go/cmd/packlookup",
      file,
      pack.root,
      String(pack.manifestLength),
      join(dir, "queries"),
    ];
    const go = run(goArgs(join(dir, "pack")));
    expect(go.stderr.toString()).toBe("");
    expect(go.stdout.toString() === expected).toBe(true);
    await Bun.write(join(dir, "bad"), graft(wrongRpc));
    const bad = run(goArgs(join(dir, "bad")));
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr.toString()).toContain("do not match the pinned root");

    const misplaced = pack.pages.map((p) => ({ ...p, chains: [...p.chains] }));
    misplaced[1]!.chains.push(misplaced[0]!.chains.pop()!);
    await Bun.write(join(dir, "misplaced"), tsv(misplaced));
    const rejected = run([
      oracle,
      join(dir, "misplaced"),
      join(dir, "queries"),
    ]);
    expect(rejected.exitCode).toBe(1);
    expect(rejected.stderr.toString()).toContain("does not cover");
  },
  60_000,
);
