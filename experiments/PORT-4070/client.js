// @ts-check
// Browser, Node and Bun client. Uses only fetch, crypto.subtle and
// DecompressionStream. Bytes are hashed before they are decompressed or parsed.

/** @typedef {(offset: number, length: number) => Promise<Uint8Array>} Source */
/** @typedef {{ start: number, offset: number, length: number, hash: string }} PageRef */

const hex = (/** @type {Uint8Array} */ bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const digest = async (/** @type {Uint8Array} */ bytes) =>
  hex(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        /** @type {BufferSource} */ (bytes),
      ),
    ),
  );

/**
 * A static file on any host. Accepts servers that ignore Range.
 * @param {string} url
 * @returns {Source}
 */
export function httpSource(url) {
  /** @type {Uint8Array | undefined} */
  let whole;
  return async (offset, length) => {
    if (!whole) {
      const response = await fetch(url, {
        headers: { range: `bytes=${offset}-${offset + length - 1}` },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = new Uint8Array(await response.arrayBuffer());
      if (response.status === 206) return body;
      whole = body;
    }
    return whole.subarray(offset, offset + length);
  };
}

/** @param {Uint8Array} bytes @returns {Source} */
export const memorySource = (bytes) => async (offset, length) =>
  bytes.subarray(offset, offset + length);

/**
 * Pass `manifest` (shipped inside the app, still checked against `root`) to save
 * the first round trip. Without it the manifest is fetched from `sources`.
 * @param {{ root: string, manifestBytes: number, sources: Source[], manifest?: Uint8Array }} options
 */
export function openRegistry({
  root,
  manifestBytes,
  sources,
  manifest: local,
}) {
  /** @type {Promise<PageRef[]> | undefined} */
  let manifest;
  /** @type {Map<number, Promise<Map<number, any>>>} */
  const pages = new Map();

  // First source whose bytes match the expected hash. A bad mirror costs time,
  // never correctness.
  async function verified(
    /** @type {number} */ offset,
    /** @type {number} */ length,
    /** @type {string} */ expected,
    /** @type {Source[]} */ from = sources,
  ) {
    const reasons = [];
    for (const [i, read] of from.entries()) {
      try {
        const bytes = await read(offset, length);
        if ((await digest(bytes)) === expected) return bytes;
        reasons.push(`source ${i}: hash mismatch`);
      } catch (error) {
        reasons.push(`source ${i}: ${error}`);
      }
    }
    throw new Error(
      `No source returned authentic bytes (${reasons.join("; ")})`,
    );
  }

  async function loadManifest() {
    const from = local ? [async () => local, ...sources] : sources;
    const bytes = await verified(8, manifestBytes, root, from);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    return Array.from({ length: view.getUint32(0, true) }, (_, i) => {
      const at = 4 + 48 * i;
      return {
        start: Number(view.getBigUint64(at, true)),
        offset: view.getUint32(at + 8, true),
        length: view.getUint32(at + 12, true),
        hash: hex(bytes.subarray(at + 16, at + 48)),
      };
    });
  }

  async function loadPage(/** @type {PageRef} */ ref) {
    const bytes = await verified(ref.offset, ref.length, ref.hash);
    const stream = new Blob([/** @type {BlobPart} */ (bytes)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    /** @type {any[]} */
    const chains = await new Response(stream).json();
    return new Map(chains.map((chain) => [chain.chainId, chain]));
  }

  /**
   * The record, or undefined when the registry provably has no such chain.
   * Rejects when neither can be established; an outage is never a "miss".
   * @param {number} id
   */
  async function getChainById(id) {
    if (!Number.isSafeInteger(id) || id <= 0) return undefined;
    // A failed load is not cached, so a later call can recover.
    manifest ??= loadManifest().catch((error) => {
      manifest = undefined;
      throw error;
    });
    const refs = await manifest;
    let low = 0;
    let high = refs.length;
    while (low < high) {
      const middle = low + ((high - low) >> 1);
      if (/** @type {PageRef} */ (refs[middle]).start <= id) low = middle + 1;
      else high = middle;
    }
    const index = low - 1; // start_0 is 0, so index >= 0.
    let page = pages.get(index);
    if (!page) {
      page = loadPage(/** @type {PageRef} */ (refs[index])).catch((error) => {
        pages.delete(index);
        throw error;
      });
      pages.set(index, page);
    }
    return (await page).get(id);
  }
  return { getChainById };
}
