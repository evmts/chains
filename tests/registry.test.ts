import { join } from "node:path";
import { planSymbols, type History } from "../scripts/symbols";
import { missingIds } from "../bench/misses";
import { expect, test } from "bun:test";
import { CHAIN_ID_FLR14, flr14, getChainById } from "../index";
import {
  assertNoTemplateRpcs,
  type ChainData,
  normalizeEthereumListsEntry,
  normalizeRegistryEntry,
  parseSnapshot,
  readRegistryEntry,
  validateChain,
} from "../scripts/chainlist";

const revision = "0123456789abcdef0123456789abcdef01234567";
const sources = [
  { normalize: normalizeRegistryEntry, file: "chainid-14.js" },
  { normalize: normalizeEthereumListsEntry, file: "eip155-14.json" },
];

function chainRecord(): ChainData {
  return {
    chainId: 14,
    name: "Fixture Network",
    chain: "Fixture",
    shortName: "fixture",
    rpc: ["https://rpc.example.org"],
    nativeCurrency: { name: "Fixture Token", symbol: "FIX", decimals: 18 },
  };
}

test("public lookup rejects the string form of a registered chain ID", () => {
  expect(getChainById(CHAIN_ID_FLR14)).toBe(flr14);
  expect(
    getChainById(String(CHAIN_ID_FLR14) as unknown as number),
  ).toBeUndefined();
});

test("reads nested registry literals with only a named data export", () => {
  const source =
    "export const data = { endpoints: { 14: `https://rpc.example.org` }, active: false };";

  expect(readRegistryEntry(source, "chainid-14.js")).toEqual({
    endpoints: { 14: "https://rpc.example.org" },
    active: false,
  });
});

test("parses an ordered snapshot containing the maximum safe chain ID", () => {
  const snapshot = {
    revision,
    chains: [
      chainRecord(),
      { ...chainRecord(), chainId: Number.MAX_SAFE_INTEGER },
    ],
  };

  expect(parseSnapshot(snapshot)).toEqual(snapshot);
});

test("rejects full-length snapshot revisions outside lowercase hexadecimal", () => {
  for (const invalidRevision of [
    revision.toUpperCase(),
    "g" + revision.slice(1),
  ]) {
    expect(() =>
      parseSnapshot({ revision: invalidRevision, chains: [chainRecord()] }),
    ).toThrow("Expected a full upstream commit SHA");
  }
});

test("requires RPC URLs in snapshots to be strings", () => {
  const chain = { ...chainRecord(), rpc: [{ url: "https://rpc.example.org" }] };

  expect(() => parseSnapshot({ revision, chains: [chain] })).toThrow(
    "Expected an array of RPC URLs",
  );
});

test("both normalizers preserve explicit chain labels and upstream metadata", () => {
  const entry = {
    ...chainRecord(),
    infoURL: "https://docs.example.org",
    status: "active",
  };

  for (const { normalize, file } of sources) {
    expect(normalize(structuredClone(entry), file)).toEqual(entry);
  }
});

test("both normalizers retain chains whose RPCs are all filtered out", () => {
  for (const { normalize, file } of sources) {
    const entry = { ...chainRecord(), rpc: ["https://rpc.example.org/${KEY}"] };

    expect(normalize(entry, file).rpc).toEqual([]);
  }
});

test("validates optional network IDs as unsigned safe integers", () => {
  for (const networkId of [0, Number.MAX_SAFE_INTEGER]) {
    expect(validateChain({ ...chainRecord(), networkId }).networkId).toBe(
      networkId,
    );
  }
  for (const networkId of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "14"]) {
    expect(() => validateChain({ ...chainRecord(), networkId })).toThrow(
      "Expected an unsigned integer for networkId",
    );
  }
});

test("accepts both endpoints of the native currency decimals range", () => {
  for (const decimals of [0, 255]) {
    const chain = chainRecord();
    chain.nativeCurrency.decimals = decimals;

    expect(validateChain(chain).nativeCurrency.decimals).toBe(decimals);
  }
});

test("requires an explorer standard to be a string when supplied", () => {
  const explorer = {
    name: "Fixture Explorer",
    url: "https://scan.example.org",
  };
  const chain = { ...chainRecord(), explorers: [explorer] };

  expect(validateChain(chain).explorers).toEqual([explorer]);
  expect(() =>
    validateChain({ ...chain, explorers: [{ ...explorer, standard: 3091 }] }),
  ).toThrow("Expected a string for explorer.standard");
});

test("packed smoke and benchmark misses skip registered high IDs", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const ids = [1, 2, 3, 4, 5, max - 3, max];
  const misses = missingIds(ids);
  expect(new Set(misses).size).toBe(ids.length);
  expect(missingIds(ids, 1)).toEqual(misses.slice(0, 1));
  for (const id of misses) {
    expect(Number.isSafeInteger(id) && id > 0).toBe(true);
    expect(ids).not.toContain(id);
  }
});

// No src/ in this fixture: only explicit symbolOwners or the lowest ID
// can determine the incumbent. The generation suite also tests migration
// from real published declarations.
function plan(records: ChainData[], history: History = { shortNames: {} }) {
  return planSymbols(
    join(import.meta.dir, "no-previous-output"),
    new Map(records.map((chain) => [chain.chainId, chain])),
    history,
  );
}

function named(shortName: string, chainId = 14) {
  return { ...chainRecord(), shortName, chainId };
}

test("no compatibility state is written for unambiguous primary symbols", () => {
  const a = named("red", 1);
  const b = named("red", 2);
  const p = plan([a, b]);
  expect(p.owners).toBeUndefined();
  expect(p.symbols("ts").get(a).record).toBe("red1");
  expect(p.symbols("ts").get(b).record).toBe("red2");
});

test("word boundaries produce distinct record and ID conventions", () => {
  const row = named("blue-sky");
  const p = plan([row]);
  expect(p.symbols("ts").get(row)).toEqual({
    record: "blueSky14",
    id: "CHAIN_ID_BLUE_SKY14",
  });
  expect(p.symbols("go").get(row)).toEqual({
    record: "BlueSky14",
    id: "ChainIDBLUE_SKY14",
  });
  expect(p.symbols("zig").get(row)).toEqual({
    record: "blue_sky_14",
    id: "CHAIN_ID_BLUE_SKY_14",
  });
});

test("digit-prefixed slugs yield an exported Go record and legal TS and Zig names", () => {
  const row = named("5-net");
  const p = plan([row]);
  expect(p.symbols("ts").get(row).record).toBe("_5Net14");
  expect(p.symbols("go").get(row).record).toBe("Chain5Net14");
  expect(p.symbols("zig").get(row).record).toBe("_5_net_14");
});

test("Zig collapses mixed separators without changing letter case", () => {
  const row = named("Net..__/-A");
  expect(plan([row]).symbols("zig").get(row)).toEqual({
    record: "Net_A_14",
    id: "CHAIN_ID_NET_A_14",
  });
});

test("historical empty shortName falls back to the long name", () => {
  const row = named("live");
  const p = plan([row], { shortNames: { 14: "" } });
  expect(p.symbols("ts").aliases[0]?.record).toBe("fixtureNetwork14");
  expect(p.symbols("go").aliases[0]?.record).toBe("FixtureNetwork14");
});

test("a compatibility record must resolve to a live chain ID", () => {
  expect(() =>
    plan([named("current")], { shortNames: { 99: "gone" } }),
  ).toThrow("Missing chain 99 for compatibility alias");
});

test("duplicate aliases collapse after language-specific sanitization", () => {
  const p = plan([named("current")], {
    shortNames: { 14: ["old-net", "old_net", "old-net"] },
  });
  for (const language of ["go", "ts", "zig"] as const) {
    const { aliases } = p.symbols(language);
    expect(aliases.filter((a) => a.record)).toHaveLength(1);
    expect(aliases.filter((a) => a.id)).toHaveLength(1);
  }
  expect(p.owners).toBeUndefined();
});

test("an old name identical to the current slug emits no self reference", () => {
  const p = plan([named("current")], { shortNames: { 14: "current" } });
  for (const language of ["go", "ts", "zig"] as const) {
    const [alias] = p.symbols(language).aliases;
    expect(alias?.id).toBeUndefined();
    expect(alias?.record).toBeUndefined();
  }
});

test("Zig case-only rename keeps the old record but not a duplicate ID", () => {
  const p = plan([named("live")], { shortNames: { 14: "Live" } });
  const [alias] = p.symbols("zig").aliases;
  expect(alias?.record).toBe("Live_14");
  expect(alias?.id).toBeUndefined();
  expect(alias?.target.record).toBe("live_14");
  expect(p.symbols("go").aliases[0]?.record).toBeUndefined();
});

test("every historical spelling points directly to the current record", () => {
  const row = named("third");
  const p = plan([row], { shortNames: { 14: ["first", "second"] } });
  for (const lang of ["ts", "go", "zig"] as const) {
    const symbols = p.symbols(lang);
    expect(symbols.aliases.map((a) => a.target)).toEqual([
      symbols.get(row),
      symbols.get(row),
    ]);
  }
});

test("planning aliases twice does not consume the first plan's claims", () => {
  const p = plan([named("new")], { shortNames: { 14: "prior" } });
  const first = p.symbols("ts").aliases;
  expect(first[0]?.record).toBe("prior14");
  expect(p.symbols("ts").aliases).toEqual(first);
});

test("an unpublished collision elects the smallest numeric ID regardless of insertion order", () => {
  const lower = named("x12", 3);
  const higher = named("x", 123);
  const p = plan([higher, lower]);
  expect(p.owners).toEqual(plan([lower, higher]).owners);
  expect(p.owners?.["ts:x123"]).toBe("record_3");
  expect(p.symbols("ts").get(higher).record).toBe("x123__record_123_compat");
  expect(p.symbols("ts").get(lower).record).toBe("x123");
});

test("Zig's explicit separator prevents a digit-suffix collision", () => {
  const a = named("x1", 23);
  const b = named("x", 123);
  const p = plan([a, b]);
  expect(p.symbols("zig").get(a).record).toBe("x1_23");
  expect(p.symbols("zig").get(b).record).toBe("x_123");
  expect(Object.keys(p.owners!).some((key) => key.startsWith("zig:"))).toBe(
    false,
  );
});

test("persisted owner wins even when a lower chain ID arrives later", () => {
  const incumbent = named("a", 123);
  const challenger = named("a12", 3);
  const owners = { "ts:a123": "record_123" };
  const p = plan([challenger, incumbent], {
    shortNames: {},
    symbolOwners: owners,
  });
  expect(p.symbols("ts").get(incumbent).record).toBe("a123");
  expect(p.symbols("ts").get(challenger).record).toBe("a123__record_3_compat");
  expect(owners).toEqual({ "ts:a123": "record_123" });
});

test("record ownership does not implicitly assign a separately claimed ID constant", () => {
  const low = named("a12", 3);
  const high = named("a", 123);
  const p = plan([low, high], {
    shortNames: {},
    symbolOwners: { "ts:a123": "record_123", "ts:CHAIN_ID_A123": "id_3" },
  });
  expect(p.symbols("ts").get(high)).toEqual({
    record: "a123",
    id: "CHAIN_ID_A123__id_123_compat",
  });
  expect(p.symbols("ts").get(low)).toEqual({
    record: "a123__record_3_compat",
    id: "CHAIN_ID_A123",
  });
});

test("missing published owner fails even if only one new claimant remains", () => {
  expect(() =>
    plan([named("a12", 3)], {
      shortNames: {},
      symbolOwners: { "ts:a123": "record_123" },
    }),
  ).toThrow("Missing published owner of ts:a123");
});

test("saved collision decisions stabilize a clean rerun", () => {
  const rows = [named("a12", 3), named("a1", 23), named("a", 123)];
  const first = plan(rows);
  const next = plan([...rows].reverse(), {
    shortNames: {},
    symbolOwners: first.owners,
  });
  expect(next.owners).toBeUndefined();
  for (const lang of ["ts", "zig", "go"] as const) {
    for (const row of rows)
      expect(next.symbols(lang).get(row)).toEqual(first.symbols(lang).get(row));
  }
});

test("a historical claim can win over a primary without redirecting its target", () => {
  const old = named("current", 123);
  const recent = named("net12", 3);
  const p = plan([old, recent], {
    shortNames: { 123: "net" },
    symbolOwners: { "ts:net123": "record_123" },
  });
  const symbols = p.symbols("ts");
  expect(symbols.aliases[0]?.record).toBe("net123");
  expect(symbols.aliases[0]?.target.record).toBe("current123");
  expect(symbols.get(recent).record).toBe("net123__record_3_compat");
});

test("aliases of a displaced primary point to its suffixed declarations", () => {
  const p = plan([named("c1", 23), named("c", 123)], {
    shortNames: { 123: "before" },
  });
  const [alias] = p.symbols("go").aliases;
  expect(alias?.target).toEqual({
    record: "C123__record_123_compat",
    id: "ChainIDC123__id_123_compat",
  });
});

test("Go export repair can create a collision absent in TypeScript", () => {
  const a = named("5", 12);
  const b = named("Chain51", 2);
  const p = plan([a, b]);
  expect(p.symbols("go").get(a).record).toBe("Chain512__record_12_compat");
  expect(p.symbols("ts").get(a).record).toBe("_512");
  expect(p.symbols("ts").get(b).record).toBe("chain512");
});

test("raw source records keep explicit zero network IDs through normalization", () => {
  for (const { normalize, file } of sources) {
    expect(normalize({ ...chainRecord(), networkId: 0 }, file).networkId).toBe(
      0,
    );
  }
});

test("normalization distinguishes absent chain labels from explicitly null labels", () => {
  for (const { normalize, file } of sources) {
    expect(() => normalize({ ...chainRecord(), chain: null }, file)).toThrow(
      "Expected a string for chain",
    );
  }
});

test("RPC unwrapping preserves duplicate endpoints and does not edit the upstream array", () => {
  for (const { normalize, file } of sources) {
    const rpc = [
      { url: "https://fixture", tracking: "none" },
      "https://fixture",
      "{key}",
    ];
    const copy = structuredClone(rpc);
    expect(normalize({ ...chainRecord(), rpc }, file).rpc).toEqual([
      "https://fixture",
      "https://fixture",
    ]);
    expect(rpc).toEqual(copy);
  }
});

test("a malformed URL field still fails when all neighboring RPCs are templates", () => {
  for (const { normalize, file } of sources) {
    expect(() =>
      normalize({ ...chainRecord(), rpc: ["{a}", {}, "{b}"] }, file),
    ).toThrow("Expected an array of RPC URLs");
  }
});

test("normalizers reject alternate numeric filename spellings", () => {
  for (const { normalize, file } of sources) {
    expect(() => normalize(chainRecord(), file.replace("14", "014"))).toThrow(
      "Chain ID does not match",
    );
  }
});

test("generation guard identifies the first unsafe RPC in the first affected chain", () => {
  const bad = {
    ...chainRecord(),
    chainId: 22,
    rpc: ["https://ok", "https://first/{", "https://later/{KEY}"],
  };
  expect(() => assertNoTemplateRpcs([chainRecord(), bad])).toThrow(
    "Template RPC https://first/{ in chain 22;",
  );
});

test("generation guard permits literal dollars and closing braces in otherwise clean URLs", () => {
  expect(() =>
    assertNoTemplateRpcs([
      { ...chainRecord(), rpc: ["https://fixture/$", "https://fixture/}"] },
    ]),
  ).not.toThrow();
});

test("snapshot parser validates metadata before consuming record rows", () => {
  expect(() => parseSnapshot({ revision: 14, chains: [null] })).toThrow(
    "Expected a string for revision",
  );
});

test("snapshot parser identifies an interior ordering inversion", () => {
  const chains = [1, 3, 2, 4].map((id) => named("fixture", id));
  expect(() => parseSnapshot({ revision, chains })).toThrow(
    "Duplicate or out-of-order chain ID 2",
  );
});

test("a broken second explorer is not hidden by a valid first explorer", () => {
  const explorer = { name: "scan", url: "https://scan.example" };
  expect(() =>
    validateChain({
      ...chainRecord(),
      explorers: [explorer, { ...explorer, name: 0 }],
    }),
  ).toThrow("explorer.name");
});

test("optional metadata accepts absence but does not silently coerce present invalid values", () => {
  expect(() => validateChain({ ...chainRecord(), infoURL: 42 })).toThrow(
    "infoURL",
  );
  expect(() => validateChain({ ...chainRecord(), explorers: {} })).toThrow(
    "array of explorers",
  );
});

test("currency field validation retains precise nested paths", () => {
  const chain = chainRecord();
  for (const field of ["name", "symbol", "decimals"]) {
    expect(() =>
      validateChain({
        ...chain,
        nativeCurrency: { ...chain.nativeCurrency, [field]: null },
      }),
    ).toThrow("nativeCurrency." + field);
  }
});

test("chain and network identifiers have different lower bounds", () => {
  expect(() =>
    validateChain({ ...chainRecord(), chainId: 0, networkId: 0 }),
  ).toThrow("positive chainId");
});

test("literal reader keeps the last repeated key at every depth", () => {
  const source =
    'export const data = { name: "old", name: "new", nested: { 1: true, "1": false } };';
  expect(readRegistryEntry(source, "fixture.js")).toEqual({
    name: "new",
    nested: { "1": false },
  });
});

test("literal reader decodes escaped text and preserves whitespace in strings", () => {
  expect(
    readRegistryEntry(
      String.raw`export const data = { name: "  line\n\u03BB " };`,
      "fixture.js",
    ),
  ).toEqual({ name: "  line\nλ " });
});

test("literal reader distinguishes missing array elements from explicit null", () => {
  expect(
    readRegistryEntry("export const data = [null, false, 0];", "fixture.js"),
  ).toEqual([null, false, 0]);
  expect(() =>
    readRegistryEntry("export const data = [1,,2];", "fixture.js"),
  ).toThrow();
});

test("literal reader rejects non-finite numeric literals", () => {
  expect(() =>
    readRegistryEntry("export const data = { id: 1e999 };", "fixture.js"),
  ).toThrow("Invalid number");
});

test("literal reader requires exactly one variable declarator", () => {
  expect(() =>
    readRegistryEntry("export const data = {}, other = {};", "fixture.js"),
  ).toThrow("exported data object");
});

test("literal reader does not infer a data export from destructuring", () => {
  expect(() =>
    readRegistryEntry("export const { data } = { data: {} };", "fixture.js"),
  ).toThrow("exported data object");
});

test("literal reader requires default export to refer to the named binding", () => {
  expect(() =>
    readRegistryEntry(
      "export const data = {}; export default {};",
      "fixture.js",
    ),
  ).toThrow("only the data export");
});

test("literal reader rejects computed keys even when the expression is constant", () => {
  expect(() =>
    readRegistryEntry('export const data = { ["name"]: "net" };', "fixture.js"),
  ).toThrow("literal property");
});

test("literal reader requires explicit field initializers instead of shorthand references", () => {
  expect(() =>
    readRegistryEntry("export const data = { name };", "fixture.js"),
  ).toThrow("literal property");
});

test("missing ID generation continues past a short request list without collisions", () => {
  const ids = [1, 3, Number.MAX_SAFE_INTEGER];
  const misses = missingIds(ids, 6);
  expect(misses[0]).toBe(2);
  expect(misses[1]).toBe(4);
  expect(new Set([...ids, ...misses]).size).toBe(ids.length + 6);
  expect(misses.every(Number.isSafeInteger)).toBe(true);
});

test("public lookup does not coerce numeric-looking objects", () => {
  let conversions = 0;
  const input = {
    [Symbol.toPrimitive]() {
      conversions++;
      return 14;
    },
  };
  expect(getChainById(input as unknown as number)).toBeUndefined();
  expect(conversions).toBe(0);
});
