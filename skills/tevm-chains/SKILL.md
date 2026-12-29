---
name: tevm-chains
description: Look up EVM chain IDs, names, native currencies, public RPC URLs and block explorers offline with @tevm/chains (evmts/chains) in TypeScript, Zig or Go. Use when code needs a chain ID or chain metadata, when adding or checking a network in a config, or before writing a chain ID, RPC URL or explorer URL from memory.
---

# @tevm/chains

`@tevm/chains` holds the [ethereum-lists/chains](https://github.com/ethereum-lists/chains) registry, overlaid with the [DefiLlama Chainlist](https://github.com/DefiLlama/chainlist) additions, as generated constants for TypeScript, Zig and Go. A lookup reads local data and makes no network call.

Use it instead of memory. Chain IDs, RPC URLs and explorer URLs written from memory are a common source of wrong-network bugs.

## Install

| Language   | Command                                                                               |
| ---------- | ------------------------------------------------------------------------------------- |
| TypeScript | `bun add github:evmts/chains`                                                         |
| Zig 0.17.1 | `zig fetch --save=chains https://github.com/evmts/chains/archive/<commit-sha>.tar.gz` |
| Go 1.23.4+ | `go get github.com/evmts/chains/src@main`                                             |

Check the npm version before you use `bun add @tevm/chains`: run `npm view @tevm/chains version`. Version `0.0.1` has 163 chains and has no constant for Ethereum or Base, so the examples below do not give these results against it. The GitHub install gives the full registry.

## Look up a chain by ID

Pass the numeric chain ID. You do not need a named constant.

```ts
import { getChainById } from "@tevm/chains";

const base = getChainById(8453);
console.log(base?.name); // Base
console.log(base?.nativeCurrency.symbol); // ETH
console.log(base?.nativeCurrency.decimals); // 18
console.log(base?.explorers?.[0]?.url); // https://basescan.org
console.log(getChainById(0)); // undefined
console.log(getChainById(Number.NaN)); // undefined
console.log(getChainById(Number.MAX_SAFE_INTEGER + 1)); // undefined
```

`getChainById` returns `undefined` for an unknown ID and for any value that is not a positive safe integer. Direct indexing with `chainById[id]` also returns `Chain | undefined` and skips the input guard. `allChains` is the whole registry in ascending chain ID order.

## Find a chain by name

No function looks up by name. Filter `allChains`, then use the ID you find.

```ts
import { allChains } from "@tevm/chains";

const matches = allChains.filter((chain) => /arbitrum one/i.test(chain.name));
const found = matches.map((chain) => `${chain.chainId} ${chain.name}`);
console.log(found.join(", ")); // 42161 Arbitrum One
```

## Named constants

Each chain exports an ID constant and a record. The name joins the upstream `shortName` and the chain ID, so you cannot derive it from the chain's display name: Arbitrum One has `shortName` `arb1` and becomes `CHAIN_ID_ARB142161`.

| Chain ID | Name             | TypeScript ID constant | TypeScript record | Zig ID constant         | Go ID constant       |
| -------: | ---------------- | ---------------------- | ----------------- | ----------------------- | -------------------- |
|        1 | Ethereum Mainnet | `CHAIN_ID_ETH1`        | `eth1`            | `CHAIN_ID_ETH_1`        | `ChainIDETH1`        |
|       10 | OP Mainnet       | `CHAIN_ID_OETH10`      | `oeth10`          | `CHAIN_ID_OETH_10`      | `ChainIDOETH10`      |
|      137 | Polygon Mainnet  | `CHAIN_ID_POL137`      | `pol137`          | `CHAIN_ID_POL_137`      | `ChainIDPOL137`      |
|     8453 | Base             | `CHAIN_ID_BASE8453`    | `base8453`        | `CHAIN_ID_BASE_8453`    | `ChainIDBASE8453`    |
|    42161 | Arbitrum One     | `CHAIN_ID_ARB142161`   | `arb142161`       | `CHAIN_ID_ARB1_42161`   | `ChainIDARB142161`   |
| 11155111 | Ethereum Sepolia | `CHAIN_ID_SEP11155111` | `sep11155111`     | `CHAIN_ID_SEP_11155111` | `ChainIDSEP11155111` |

Never guess a constant name. Find it by ID in the installed declarations:

```sh
grep -m1 ' = 8453;' node_modules/@tevm/chains/src/chains.d.ts
# export declare const CHAIN_ID_BASE8453 = 8453;
```

```ts
import { CHAIN_ID_ARB142161, arb142161, getChainById } from "@tevm/chains";

console.log(CHAIN_ID_ARB142161); // 42161
console.log(getChainById(CHAIN_ID_ARB142161) === arb142161); // true
```

A published constant is never removed or renamed. A chain that upstream renames keeps its old names as aliases. If two names collide, the existing export keeps its spelling and the new symbol gets a suffix. Look up the exact identifier in the shipped declarations. Zig always exposes a typed explorer array, which can be empty.

## RPC URLs

`rpc` lists public endpoints copied from the upstream registries. Nothing here checks that an endpoint is up, honest or free of rate limits, and some chains list none. Ask the person which endpoint to use before you put one in production code or send a transaction through it.

The TypeScript list keeps every scheme, including `wss://`. Filter by scheme when you need HTTP:

```ts
import { getChainById } from "@tevm/chains";

const base = getChainById(8453);
const http = base?.rpc.filter((url) => url.startsWith("https://")) ?? [];
console.log(http[0]); // https://mainnet.base.org/
console.log(http.every((url) => url.startsWith("https://"))); // true
```

## Zig

Add the dependency in `build.zig`, then import the module.

```zig
const chains_dep = b.dependency("chains", .{ .target = target, .optimize = optimize });
exe.root_module.addImport("chains", chains_dep.module("chains"));
```

```zig
const chains = @import("chains");

if (chains.getChainById(chains.chains.CHAIN_ID_BASE_8453)) |base| {
    std.debug.print("{s} {s}\n", .{ base.name, base.native_currency.symbol });
}
```

`getChainById` takes a `u64` and returns `?Chain`. `chains.all_chains` is the registry. Fields use snake case: `chain_id`, `short_name`, `native_currency`, `info_url`.

## Go

```go
import chains "github.com/evmts/chains/src"

base := chains.GetChainByID(chains.ChainIDBASE8453)
if base != nil {
	fmt.Println(base.Name, base.NativeCurrency.Symbol)
}
```

`GetChainByID` takes a `uint64` and returns `*Chain`, or `nil` for an unknown ID. `chains.ChainByID` is the map index and `chains.AllChains` is the registry.

Go prefixes record names that start with a digit with `Chain`. For example, `chains.Chain5ire995` has ID `chains.ChainID5IRE995`.

## Differences between languages

| Behavior            | TypeScript                           | Zig and Go                        |
| ------------------- | ------------------------------------ | --------------------------------- |
| Unknown ID          | `undefined`                          | `null` in Zig, `nil` in Go        |
| RPC URL schemes     | All, including `wss://`              | `http://` and `https://` only     |
| Extra upstream keys | Kept, such as `faucets` and `status` | Dropped                           |
| Missing network ID  | `networkId` is `undefined`           | The chain ID is used in its place |

## Rules

- Treat every exported record and collection as read-only. They are shared objects, and a write changes them for the whole process.
- Do not copy a record into your source. Import it, so a registry refresh reaches your code.
- To add or correct a chain, change the upstream registry. Files under `src/chains.*` are generated; the repository's [AGENTS.md](https://github.com/evmts/chains/blob/main/AGENTS.md) covers the generator.

## No MCP server

This project ships no MCP server. A lookup is one local function call, and a server would add a process and tool schemas to do the same thing.

## Checking the documented behavior

The example tests run the skill’s TypeScript blocks and compare the printed lines with their comments.
They check the constants table against the generated TypeScript, Zig and Go sources.
The unit tests check that looking up `CHAIN_ID_FLR14` returns `flr14` and that ID zero returns `undefined`.

After installing dependencies, run `bun test tests/skill.test.ts tests/unit.test.ts` from the repository root.

See [skill.test.ts](https://github.com/evmts/chains/blob/main/tests/skill.test.ts) and [unit.test.ts](https://github.com/evmts/chains/blob/main/tests/unit.test.ts).
Update this page in the same change as a [linked test](https://github.com/evmts/chains/blob/main/.smithers/doc-tests.json).
