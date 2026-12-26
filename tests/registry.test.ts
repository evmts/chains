import { missingIds } from "../bench/misses";
import { expect, test } from "bun:test";
import { CHAIN_ID_FLR14, flr14, getChainById } from "../index";
import {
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
