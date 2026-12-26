import { planSymbols } from "../scripts/symbols";
import { expect, setDefaultTimeout, test } from "bun:test";
import { allChains, chainById, getChainById } from "../index";
import {
  normalizeEthereumListsEntry,
  normalizeRegistryEntry,
  readRegistryEntry,
  validateChain,
} from "../scripts/chainlist";

const SEED = Number(process.env.FUZZ_SEED ?? "20260405") >>> 0;
const ITERATIONS = Number(process.env.FUZZ_ITERATIONS ?? "2000");

// Nightly campaigns use 200,000 iterations. Allow 250 ms per thousand,
// retaining Bun's five-second smoke budget and a two-minute upper bound.
setDefaultTimeout(
  Math.min(120_000, Math.max(5_000, Math.ceil(ITERATIONS / 4))),
);

function makePrng(initialSeed: number) {
  let state = initialSeed >>> 0 || 0x9e3779b9;
  const nextU32 = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const nextRange = (max: number): number => (max <= 1 ? 0 : nextU32() % max);
  const pick = <T>(items: readonly T[]): T => items[nextRange(items.length)]!;
  return { nextU32, nextRange, pick };
}

const SLUG_ALPHABET =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_./:@!$ \t\u00e9\u26a1";

function randomString(
  prng: ReturnType<typeof makePrng>,
  maxLen: number,
  alphabet = SLUG_ALPHABET,
): string {
  const len = prng.nextRange(maxLen + 1);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += alphabet[prng.nextRange(alphabet.length)]!;
  }
  return out;
}

test("fuzz: getChainById matches chainById across 2,500+ randomized and adversarial IDs", () => {
  const prng = makePrng(SEED ^ 0x1111);
  const total = Math.max(ITERATIONS, 2500);
  const knownIds = allChains.map((c) => c.chainId);

  for (let i = 0; i < total; i++) {
    const mode = i % 7;
    let candidate: unknown;
    if (mode === 0) {
      // Known chain ID
      candidate = prng.pick(knownIds);
    } else if (mode === 1) {
      // Boundary neighbor of a known chain ID
      const base = prng.pick(knownIds);
      const delta = prng.pick([-2, -1, 1, 2]);
      candidate = base + delta;
    } else if (mode === 2) {
      // Dense low integer range
      candidate = prng.nextRange(100_000);
    } else if (mode === 3) {
      // Full 53-bit safe integer range
      candidate = (prng.nextU32() & 0x1fffff) * 2 ** 32 + prng.nextU32();
    } else if (mode === 4) {
      // Bit-flipped known chain ID
      const base = prng.pick(knownIds);
      const bit = 1 << prng.nextRange(30);
      candidate = Math.abs((base ^ bit) >>> 0);
    } else if (mode === 5) {
      // Invalid numeric edge values
      candidate = prng.pick([
        0,
        -0,
        -1,
        -prng.nextU32(),
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        Number.MAX_SAFE_INTEGER + 1,
        Number.MAX_SAFE_INTEGER + prng.nextRange(1000) + 1,
        1.5,
        0.0001,
        8453.1,
      ]);
    } else {
      // Prototype-pollution & non-number adversarial inputs
      candidate = prng.pick([
        "1",
        "8453",
        "__proto__",
        "constructor",
        "toString",
        "valueOf",
        "hasOwnProperty",
        null,
        undefined,
        {},
        [],
      ]);
    }

    const got = getChainById(candidate as number);
    const expected =
      typeof candidate === "number" &&
      Number.isSafeInteger(candidate) &&
      candidate > 0
        ? chainById[candidate]
        : undefined;
    expect(got).toBe(expected);
  }
});

test("fuzz: randomized slugs and shortNames through validateChain & normalizeRegistryEntry", () => {
  const prng = makePrng(SEED ^ 0x2222);
  const total = Math.max(Math.floor(ITERATIONS * 0.75), 1500);

  for (let i = 0; i < total; i++) {
    const chainId = prng.nextRange(1_000_000_000) + 1;
    const shortName = randomString(prng, 24);
    const name = randomString(prng, 32);
    const chainLabel = i % 3 === 0 ? undefined : randomString(prng, 16);
    const decimals = prng.nextRange(256);

    const raw = {
      name,
      ...(chainLabel !== undefined ? { chain: chainLabel } : {}),
      shortName,
      chainId,
      rpc: [`https://rpc-${chainId}.example.org`],
      nativeCurrency: {
        name: randomString(prng, 16),
        symbol: randomString(prng, 8),
        decimals,
      },
    };

    const normalized = normalizeRegistryEntry(
      structuredClone(raw),
      `chainid-${chainId}.js`,
    );
    expect(normalized.chainId).toBe(chainId);
    expect(normalized.shortName).toBe(shortName);
    expect(normalized.chain).toBe(chainLabel ?? shortName);
    expect(validateChain(normalized)).toBe(normalized);
    const { symbols } = planSymbols(".", new Map([[chainId, normalized]]), {
      shortNames: {},
    });
    expect(symbols("ts").get(normalized).record).toMatch(/^[a-z_]\w+$/);
    expect(symbols("go").get(normalized).record).toMatch(/^[A-Z]\w+$/);
    expect(symbols("zig").get(normalized).record).toMatch(/^[A-Za-z_]\w+$/);

    // Mismatched filename must always be rejected
    expect(() =>
      normalizeRegistryEntry(structuredClone(raw), `chainid-${chainId + 1}.js`),
    ).toThrow("Chain ID does not match");
  }
});

test("fuzz: malformed and ${...} template RPC URLs are strictly sanitized or rejected", () => {
  const prng = makePrng(SEED ^ 0x3333);
  const total = Math.max(Math.floor(ITERATIONS * 0.75), 1500);
  const templates = [
    "{CONDUIT_API_KEY}",
    "{",
    "${INFURA_API_KEY}",
    "${ALCHEMY_API_KEY}",
    "${API_KEY}",
    "${}",
    "${nested${inner}}",
    "${",
  ];
  const schemes = ["https://", "http://", "wss://", "ws://", "ipc://", ""];

  for (let i = 0; i < total; i++) {
    const chainId = prng.nextRange(10_000_000) + 1;
    const rpcCount = prng.nextRange(8);
    const rpcs: unknown[] = [];
    const expectedClean: string[] = [];

    for (let j = 0; j < rpcCount; j++) {
      const injectTemplate = prng.nextRange(2) === 0;
      const scheme = prng.pick(schemes);
      const host = randomString(
        prng,
        18,
        "abcdefghijklmnopqrstuvwxyz0123456789.-",
      );
      let url = `${scheme}${host}`;
      if (injectTemplate) {
        const tpl = prng.pick(templates);
        const pos = prng.nextRange(url.length + 1);
        url = url.slice(0, pos) + tpl + url.slice(pos);
      } else {
        // Ensure no accidental "{"
        url = url.replaceAll("{", "");
        expectedClean.push(url);
      }
      // Randomly wrap in structured RPC object { url }
      rpcs.push(prng.nextRange(3) === 0 ? { url, tracking: "none" } : url);
    }

    const entry = {
      name: `Fuzz Chain ${chainId}`,
      shortName: `fuzz-${chainId}`,
      chainId,
      rpc: rpcs,
      nativeCurrency: { name: "Fuzz", symbol: "FZZ", decimals: 18 },
    };

    const normalized = normalizeEthereumListsEntry(
      entry,
      `eip155-${chainId}.json`,
    );

    // Soundness: zero "{" template URLs survive
    for (const rpc of normalized.rpc) {
      expect(rpc.includes("{")).toBe(false);
    }
    // Completeness: every non-template RPC URL is preserved in order
    expect(normalized.rpc).toEqual(expectedClean);

    // Malformed non-string RPC entries must be rejected cleanly
    if (i % 5 === 0) {
      const badRpc = prng.pick([42, null, true, { url: 123 }, { nope: "x" }]);
      expect(() =>
        normalizeEthereumListsEntry(
          { ...entry, rpc: [badRpc] },
          `eip155-${chainId}.json`,
        ),
      ).toThrow();
    }
  }
});

test("fuzz: readRegistryEntry rejects non-literals, prototype pollution, and invalid syntax", () => {
  const prng = makePrng(SEED ^ 0x4444);
  const total = Math.max(Math.floor(ITERATIONS / 4), 500);

  for (let i = 0; i < total; i++) {
    const chainId = prng.nextRange(1_000_000) + 1;
    const mode = i % 5;

    if (mode === 0) {
      // Valid literal object with randomized safe keys
      const src = `export const data = { chainId: ${chainId}, name: "Chain ${chainId}", active: ${i % 2 === 0}, rpc: ["https://rpc.example/${chainId}"] };`;
      const parsed = readRegistryEntry(src, `chainid-${chainId}.js`) as Record<
        string,
        unknown
      >;
      expect(parsed.chainId).toBe(chainId);
    } else if (mode === 1) {
      // Prototype pollution attempt must always throw
      const src = `export const data = { "__proto__": { polluted: true }, chainId: ${chainId} };`;
      expect(() => readRegistryEntry(src, `chainid-${chainId}.js`)).toThrow(
        "Prototype",
      );
    } else if (mode === 2) {
      // Arbitrary executable JS expression must be rejected
      const payload = prng.pick([
        "process.exit(1)",
        "(() => 1)()",
        "new Date()",
        "1 + 2",
        "`tpl-${1}`",
      ]);
      const src = `export const data = { chainId: ${payload} };`;
      expect(() => readRegistryEntry(src, `chainid-${chainId}.js`)).toThrow();
    } else if (mode === 3) {
      // Extra statements must be rejected
      const src = `export const data = { chainId: ${chainId} }; console.log("side-effect");`;
      expect(() => readRegistryEntry(src, `chainid-${chainId}.js`)).toThrow();
    } else {
      // Random malformed JS garbage must throw cleanly (never hang or succeed)
      const garbage = randomString(prng, 40);
      expect(() =>
        readRegistryEntry(`export const data = { ${garbage}`, `bad-${i}.js`),
      ).toThrow();
    }
  }
});
