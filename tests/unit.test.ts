import { expect, test } from "bun:test";
import * as chains from "../index";
import {
  assertNoTemplateRpcs,
  normalizeEthereumListsEntry,
  normalizeRegistryEntry,
  parseSnapshot,
  readRegistryEntry,
  validateChain,
} from "../scripts/chainlist";
// `bun run test` and CI run this file only, so the refresh command tests load here.
import "./update-snapshots.test";
import "./registry.test";
import "./workflows.test";

const revision = "0".repeat(40);

function flare() {
  return structuredClone(chains.flr14);
}

test("exports refreshed chain data through the TypeScript entry point", () => {
  expect(chains.getChainById(chains.CHAIN_ID_FLR14)).toBe(chains.flr14);
  expect(chains.flr14.name).toBe("Flare Mainnet");
  expect(chains.flr14.nativeCurrency.symbol).toBe("FLR");
  expect(chains.chainById[14]).toBe(chains.flr14);
  expect(chains.getChainById(88088)?.rpc).toContain("https://rpc.plusmain.net");
  expect(chains.getChainById(0)).toBeUndefined();
});

test("exports canonical EVM mainnets and testnets from ethereum-lists and DefiLlama overlay", () => {
  const expected: Array<[number, string, string]> = [
    [chains.CHAIN_ID_ETH1, "Ethereum Mainnet", "ETH"],
    [chains.CHAIN_ID_OETH10, "OP Mainnet", "ETH"],
    [chains.CHAIN_ID_BNB56, "BNB Smart Chain Mainnet", "BNB"],
    [chains.CHAIN_ID_GNO100, "Gnosis", "XDAI"],
    [chains.CHAIN_ID_UNICHAIN130, "Unichain", "ETH"],
    [chains.CHAIN_ID_POL137, "Polygon Mainnet", "POL"],
    [chains.CHAIN_ID_MONAD143, "Monad", "MON"],
    [chains.CHAIN_ID_SONIC146, "Sonic Mainnet", "S"],
    [chains.CHAIN_ID_LENS232, "Lens", "GHO"],
    [chains.CHAIN_ID_FRAX252, "Fraxtal", "FRAX"],
    [chains.CHAIN_ID_ZKSYNC324, "zkSync Mainnet", "ETH"],
    [chains.CHAIN_ID_WC480, "World Chain", "ETH"],
    [chains.CHAIN_ID_HYPER_EVM999, "HyperEVM", "HYPE"],
    [chains.CHAIN_ID_SEI1329, "Sei Network", "SEI"],
    [chains.CHAIN_ID_SONEIUM1868, "Soneium", "ETH"],
    [chains.CHAIN_ID_ABSTRACT2741, "Abstract", "ETH"],
    [chains.CHAIN_ID_TEMPO_PRESTO4217, "Tempo Mainnet", "USD"],
    [chains.CHAIN_ID_MEGAETH4326, "MegaETH", "ETH"],
    [chains.CHAIN_ID_MANTLE5000, "Mantle", "MNT"],
    [chains.CHAIN_ID_BASE8453, "Base", "ETH"],
    [chains.CHAIN_ID_HOLESKY17000, "Holesky", "ETH"],
    [chains.CHAIN_ID_MODE34443, "Mode", "ETH"],
    [chains.CHAIN_ID_ARB142161, "Arbitrum One", "ETH"],
    [chains.CHAIN_ID_CELO42220, "Celo Mainnet", "CELO"],
    [chains.CHAIN_ID_AVAX43114, "Avalanche C-Chain", "AVAX"],
    [chains.CHAIN_ID_INK57073, "Ink", "ETH"],
    [chains.CHAIN_ID_LINEA59144, "Linea", "ETH"],
    [chains.CHAIN_ID_BERACHAIN80094, "Berachain", "BERA"],
    [chains.CHAIN_ID_BLASTMAINNET81457, "Blast", "ETH"],
    [chains.CHAIN_ID_BASESEP84532, "Base Sepolia Testnet", "ETH"],
    [chains.CHAIN_ID_PLUME_MAINNET98866, "Plume Mainnet", "PLUME"],
    [chains.CHAIN_ID_TKO_MAINNET167000, "Taiko", "ETH"],
    [chains.CHAIN_ID_ARB_SEP421614, "Arbitrum Sepolia", "ETH"],
    [chains.CHAIN_ID_SCR534352, "Scroll", "ETH"],
    [chains.CHAIN_ID_HOE560048, "Ethereum Hoodi", "ETH"],
    [chains.CHAIN_ID_KATANA747474, "katana", "ETH"],
    [chains.CHAIN_ID_ZORA7777777, "Zora", "ETH"],
    [chains.CHAIN_ID_SEP11155111, "Ethereum Sepolia", "ETH"],
    [chains.CHAIN_ID_OPSEP11155420, "OP Sepolia Testnet", "ETH"],
  ];

  for (const [id, name, symbol] of expected) {
    const chain = chains.getChainById(id);
    expect(chain).toBeDefined();
    expect(chain?.name).toBe(name);
    expect(chain?.nativeCurrency.symbol).toBe(symbol);
    expect(chains.chainById[id]).toBe(chain);
  }
});

test("keeps published identifiers for renamed and removed entries", () => {
  expect(chains.cross612055).toBe(chains.one612055);
  expect(chains.CHAIN_ID_CROSS612055).toBe(chains.CHAIN_ID_ONE612055);
  expect(chains.zeroInterop33002).toBe(chains.zeroEvm33002);
  expect(chains.CHAIN_ID_ZERO_INTEROP33002).toBe(chains.CHAIN_ID_ZERO_EVM33002);
  expect(chains.zeroPrivate33004).toBe(chains.zeroPayments33004);
  expect(chains.zeroInteropTestnet43002).toBe(chains.zeroEvmTestnet43002);
  expect(chains.zeroPrivateTestnet43004).toBe(chains.zeroPaymentsTestnet43004);
  expect(chains.getChainById(chains.CHAIN_ID_ALPEN2892)).toBe(chains.alpen2892);
  expect(chains.getChainById(chains.CHAIN_ID_MEMENTO_TESTNET2129)).toBe(
    chains.mementoTestnet2129,
  );
  expect(chains.getChainById(chains.CHAIN_ID_MEMENTO_MAINNET51888)).toBe(
    chains.mementoMainnet51888,
  );
});

test("reads literal upstream data with comments and a default export", () => {
  expect(
    readRegistryEntry(
      "// comment\nexport const data = { value: 'a', value: 'b', items: [true, null, 1,] }; export default data;",
      "chainid-14.js",
    ),
  ).toEqual({ value: "b", items: [true, null, 1] });
  for (const source of [
    "export const data = { name: String('dynamic') };",
    "export const data = { ...something };",
    "export const data = { get name() { return 'x'; } };",
    "export const data = {}; throw new Error('side effect');",
    "export const data = { duplicateSyntax: };",
  ]) {
    expect(() => readRegistryEntry(source, "chainid-14.js")).toThrow();
  }
});

test("normalizes missing chain labels, RPC objects, and ethereum-lists template RPCs", () => {
  const entry = {
    ...flare(),
    chain: undefined,
    rpc: [{ url: "https://example.com" }],
  };
  expect(normalizeRegistryEntry(entry, "chainid-14.js")).toMatchObject({
    chain: "flr",
    rpc: ["https://example.com"],
  });
  expect(() => normalizeRegistryEntry(entry, "chainid-15.js")).toThrow(
    "Chain ID does not match",
  );

  const ethEntry = {
    ...flare(),
    chain: undefined,
    rpc: [
      "https://mainnet.infura.io/v3/${INFURA_API_KEY}",
      "https://rpc.example.org",
      { url: "https://eth-mainnet.g.alchemy.com/v2/${ALCHEMY_API_KEY}" },
      { url: "https://public.example.org" },
    ],
  };
  expect(normalizeEthereumListsEntry(ethEntry, "eip155-14.json")).toMatchObject(
    {
      chain: "flr",
      rpc: ["https://rpc.example.org", "https://public.example.org"],
    },
  );
  expect(() => normalizeEthereumListsEntry(ethEntry, "eip155-15.json")).toThrow(
    "Chain ID does not match",
  );
});

test("strips template RPCs from the DefiLlama overlay and refuses to generate from one", () => {
  // Regression: the overlay path kept `${...}` RPCs, and the overlay wins on shared
  // chain IDs, so it could reintroduce a template the ethereum-lists path had stripped.
  const overlay = {
    ...flare(),
    rpc: [
      "https://rpc.ankr.com/flare/${ANKR_API_KEY}",
      { url: "https://flare.example.org/${KEY}" },
      "https://flare-api.flare.network/ext/C/rpc",
      { url: "wss://flare.example.org/ws" },
    ],
  };
  expect(normalizeRegistryEntry(overlay, "chainid-14.js").rpc).toEqual([
    "https://flare-api.flare.network/ext/C/rpc",
    "wss://flare.example.org/ws",
  ]);
  // Malformed entries still fail closed instead of being filtered away.
  expect(() =>
    normalizeRegistryEntry({ ...flare(), rpc: [42] }, "chainid-14.js"),
  ).toThrow("Expected an object");
  expect(() =>
    normalizeRegistryEntry({ ...flare(), rpc: [{ url: 42 }] }, "chainid-14.js"),
  ).toThrow("Expected an array of RPC URLs");

  expect(() => assertNoTemplateRpcs(chains.allChains)).not.toThrow();
  expect(() =>
    assertNoTemplateRpcs([
      { ...flare(), rpc: ["https://ok.example", "https://x.example/${KEY}"] },
    ]),
  ).toThrow("Template RPC https://x.example/${KEY} in chain 14");
});

test("rejects invalid catalogs and records", () => {
  const chain = flare();
  expect(() => parseSnapshot({ revision, chains: [] })).toThrow(
    "Empty chainlist",
  );
  expect(() => parseSnapshot({ revision, chains: [chain, chain] })).toThrow(
    "Duplicate or out-of-order",
  );
  expect(() =>
    parseSnapshot({ revision, chains: [chain, { ...chain, chainId: 9 }] }),
  ).toThrow("Duplicate or out-of-order");
  expect(() => parseSnapshot({ revision: "main", chains: [chain] })).toThrow(
    "full upstream commit SHA",
  );
  expect(() =>
    validateChain({ ...chain, explorers: [{ name: "missing URL" }] }),
  ).toThrow("explorer.url");
  expect(() =>
    validateChain({
      ...chain,
      nativeCurrency: { ...chain.nativeCurrency, decimals: 256 },
    }),
  ).toThrow("decimals");
});

test("bare placeholders are removed from both sources and rejected by generation", () => {
  const url = "https://example.org/{KEY}";
  const encoded = "https://example.org/%7BKEY%7D";
  const record = () => ({ ...flare(), rpc: [url, encoded, { url }] });
  expect(normalizeEthereumListsEntry(record(), "eip155-14.json").rpc).toEqual([
    encoded,
  ]);
  expect(normalizeRegistryEntry(record(), "chainid-14.js").rpc).toEqual([
    encoded,
  ]);
  expect(() => assertNoTemplateRpcs([{ ...flare(), rpc: [url] }])).toThrow(
    "Template RPC",
  );
  expect(chains.getChainById(17071)?.rpc).toEqual([
    "https://rpc.onchainpoints.xyz",
  ]);
});
