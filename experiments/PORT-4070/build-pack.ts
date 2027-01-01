// Pack layout (little endian):
//   "CPK1" | u32 manifest length | manifest | page 0 | page 1 | ...
//   manifest = u32 page count, then per page:
//              u64 start ID | u32 offset | u32 length | 32-byte SHA-256
//   page     = raw-deflate of the UTF-8 JSON array of full chain records
// Page i answers for every ID in [start_i, start_{i+1}); start_0 is 0 and the last
// page is unbounded, so every ID, registered or not, belongs to exactly one page.
// The root is SHA-256(manifest). It is the only value a consumer has to trust.
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";

export interface Page {
  start: number;
  chains: { chainId: number }[];
}
export interface Pack {
  bytes: Uint8Array;
  root: string;
  manifestLength: number;
  pages: Page[];
}

const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest();

export function paginate(
  chains: readonly { chainId: number }[],
  targetBytes: number,
): Page[] {
  const pages: Page[] = [{ start: 0, chains: [] }];
  let size = 0;
  for (const chain of chains) {
    const length = Buffer.byteLength(JSON.stringify(chain));
    if (size > 0 && size + length > targetBytes) {
      pages.push({ start: chain.chainId, chains: [] });
      size = 0;
    }
    pages.at(-1)!.chains.push(chain);
    size += length;
  }
  return pages;
}

export function encodePages(pages: Page[]): Pack {
  const bodies = pages.map((page) =>
    deflateRawSync(JSON.stringify(page.chains), { level: 9 }),
  );
  const manifest = Buffer.alloc(4 + 48 * pages.length);
  manifest.writeUInt32LE(pages.length, 0);
  let offset = 8 + manifest.length;
  const header = Buffer.alloc(8);
  header.write("CPK1", "latin1");
  header.writeUInt32LE(manifest.length, 4);
  pages.forEach((page, i) => {
    const at = 4 + 48 * i;
    const body = bodies[i]!;
    manifest.writeBigUInt64LE(BigInt(page.start), at);
    manifest.writeUInt32LE(offset, at + 8);
    manifest.writeUInt32LE(body.length, at + 12);
    sha256(body).copy(manifest, at + 16);
    offset += body.length;
  });
  return {
    bytes: new Uint8Array(Buffer.concat([header, manifest, ...bodies])),
    root: sha256(manifest).toString("hex"),
    manifestLength: manifest.length,
    pages,
  };
}

export const PAGE_BYTES = 16_384;

export function buildPack(
  chains: readonly { chainId: number }[],
  targetBytes = PAGE_BYTES,
): Pack {
  return encodePages(paginate(chains, targetBytes));
}

if (import.meta.main) {
  const { loadRegistry } = await import("./registry");
  const out = process.argv[2];
  if (!out) throw new Error("usage: bun build-pack.ts <out.pack>");
  const { chains, revisions } = await loadRegistry();
  const pack = buildPack(chains);
  await Bun.write(out, pack.bytes);
  await Bun.write(
    `${out}.json`,
    `${JSON.stringify({ root: pack.root, manifestBytes: pack.manifestLength, revisions })}\n`,
  );
  console.log(
    `${chains.length} chains, ${pack.pages.length} pages, manifest ${pack.manifestLength} B, pack ${pack.bytes.length} B, root ${pack.root}`,
  );
}
