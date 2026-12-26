#!/usr/bin/env bun

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withWriter } from "./publish";
import { planSymbols, type History, type Symbols } from "./symbols";
import {
  assertNoTemplateRpcs,
  type ChainData,
  parseSnapshot,
} from "./chainlist";

const root = join(import.meta.dir, "..");

function httpRpcs(chain: ChainData): string[] {
  return chain.rpc.filter(
    (rpc) => rpc.startsWith("https://") || rpc.startsWith("http://"),
  );
}

function generateZigCode(chains: ChainData[], symbols: Symbols): string {
  const zig: string[] = [];

  zig.push(
    "// This file is auto-generated from ethereum-lists/chains and DefiLlama/chainlist",
  );
  zig.push("// Do not edit manually - run `bun run generate` to regenerate");
  zig.push("");
  // Generate NativeCurrency struct
  zig.push("pub const NativeCurrency = struct {");
  zig.push("    name: []const u8,");
  zig.push("    symbol: []const u8,");
  zig.push("    decimals: u8,");
  zig.push("};");
  zig.push("");

  // Generate Explorer struct
  zig.push("pub const Explorer = struct {");
  zig.push("    name: []const u8,");
  zig.push("    url: []const u8,");
  zig.push("};");
  zig.push("");

  // Generate Chain struct
  zig.push("pub const Chain = struct {");
  zig.push("    name: []const u8,");
  zig.push("    chain: []const u8,");
  zig.push("    chain_id: u64,");
  zig.push("    network_id: u64,");
  zig.push("    short_name: []const u8,");
  zig.push("    rpc: []const []const u8,");
  zig.push("    native_currency: NativeCurrency,");
  zig.push("    info_url: ?[]const u8,");
  zig.push("    explorers: []const Explorer,");
  zig.push("};");
  zig.push("");

  // Generate chain ID constants
  zig.push("// Chain IDs");
  for (const chain of chains) {
    zig.push(`pub const ${symbols.get(chain).id}: u64 = ${chain.chainId};`);
  }
  zig.push("");

  // Generate individual chain constants
  for (const chain of chains) {
    const { record: constName } = symbols.get(chain);
    zig.push(`pub const ${constName}_rpcs = [_][]const u8{`);
    for (const rpc of httpRpcs(chain)) zig.push(`    "${escapeString(rpc)}",`);
    zig.push("};");
    zig.push("");

    zig.push(`pub const ${constName}_explorers = [_]Explorer{`);
    for (const explorer of chain.explorers ?? []) {
      zig.push("    .{");
      zig.push(`        .name = "${escapeString(explorer.name)}",`);
      zig.push(`        .url = "${escapeString(explorer.url)}",`);
      zig.push("    },");
    }
    zig.push("};");
    zig.push("");

    zig.push(`pub const ${constName} = Chain{`);
    zig.push(`    .name = "${escapeString(chain.name)}",`);
    zig.push(`    .chain = "${escapeString(chain.chain)}",`);
    zig.push(`    .chain_id = ${chain.chainId},`);
    zig.push(`    .network_id = ${chain.networkId ?? chain.chainId},`);
    zig.push(`    .short_name = "${escapeString(chain.shortName)}",`);
    zig.push(`    .rpc = &${constName}_rpcs,`);
    zig.push("    .native_currency = .{");
    zig.push(`        .name = "${escapeString(chain.nativeCurrency.name)}",`);
    zig.push(
      `        .symbol = "${escapeString(chain.nativeCurrency.symbol)}",`,
    );
    zig.push(`        .decimals = ${chain.nativeCurrency.decimals},`);
    zig.push("    },");
    zig.push(
      `    .info_url = ${chain.infoURL ? `"${escapeString(chain.infoURL)}"` : "null"},`,
    );
    zig.push(`    .explorers = &${constName}_explorers,`);
    zig.push("};");
    zig.push("");
  }

  for (const { id, record, target } of symbols.aliases) {
    if (id) zig.push(`pub const ${id} = ${target.id};`);
    if (record) {
      for (const suffix of ["", "_rpcs", "_explorers"])
        zig.push(`pub const ${record}${suffix} = ${target.record}${suffix};`);
    }
    if (id || record) zig.push("");
  }

  // Generate chains array
  zig.push("pub const all_chains = [_]Chain{");
  for (const chain of chains) {
    const { record: constName } = symbols.get(chain);
    zig.push(`    ${constName},`);
  }
  zig.push("};");
  zig.push("");

  // Generate lookup function
  zig.push("pub fn getChainById(chain_id: u64) ?Chain {");
  zig.push("    var low: usize = 0;");
  zig.push("    var high: usize = all_chains.len;");
  zig.push("    while (low < high) {");
  zig.push("        const middle = low + (high - low) / 2;");
  zig.push("        const chain = all_chains[middle];");
  zig.push("        if (chain.chain_id == chain_id) return chain;");
  zig.push("        if (chain.chain_id < chain_id) {");
  zig.push("            low = middle + 1;");
  zig.push("        } else {");
  zig.push("            high = middle;");
  zig.push("        }");
  zig.push("    }");
  zig.push("    return null;");
  zig.push("}");

  return zig.join("\n");
}

function generateTypeScriptCode(chains: ChainData[], symbols: Symbols): string {
  const ts: string[] = [];

  ts.push(
    "// This file is auto-generated from ethereum-lists/chains and DefiLlama/chainlist",
  );
  ts.push("// Do not edit manually - run `bun run generate` to regenerate");
  ts.push("");

  // Generate types
  ts.push("export interface NativeCurrency {");
  ts.push("  name: string;");
  ts.push("  symbol: string;");
  ts.push("  decimals: number;");
  ts.push("  [key: string]: any;");
  ts.push("}");
  ts.push("");

  ts.push("export interface Explorer {");
  ts.push("  name: string;");
  ts.push("  url: string;");
  ts.push("  standard?: string;");
  ts.push("  [key: string]: any;");
  ts.push("}");
  ts.push("");

  ts.push("export interface Chain {");
  ts.push("  name: string;");
  ts.push("  chain: string;");
  ts.push("  chainId: number;");
  ts.push("  networkId?: number;");
  ts.push("  shortName: string;");
  ts.push("  rpc: string[];");
  ts.push("  nativeCurrency: NativeCurrency;");
  ts.push("  infoURL?: string;");
  ts.push("  explorers?: Explorer[];");
  ts.push("  [key: string]: any;");
  ts.push("}");
  ts.push("");

  // Generate chain ID constants
  ts.push("// Chain IDs");
  for (const chain of chains) {
    ts.push(`export const ${symbols.get(chain).id} = ${chain.chainId};`);
  }
  ts.push("");

  // Generate chain objects
  for (const chain of chains) {
    const { record: constName } = symbols.get(chain);
    ts.push(
      `export const ${constName}: Chain = ${JSON.stringify(chain, null, 2)};`,
    );
    ts.push("");
  }

  for (const { id, record, target } of symbols.aliases) {
    if (id) ts.push(`export const ${id} = ${target.id};`);
    if (record) ts.push(`export const ${record} = ${target.record};`);
  }
  ts.push("");

  // Generate chains array
  ts.push("export const allChains: Chain[] = [");
  for (const chain of chains) {
    const { record: constName } = symbols.get(chain);
    ts.push(`  ${constName},`);
  }
  ts.push("];");
  ts.push("");

  // Generate chain ID to chain map
  ts.push(
    "export const chainById: Record<number, Chain | undefined> = Object.fromEntries(",
  );
  ts.push("  allChains.map((chain) => [chain.chainId, chain])");
  ts.push(");");
  ts.push("");

  // Generate O(1) lookup function
  ts.push("export function getChainById(chainId: number): Chain | undefined {");
  ts.push(
    "  if (!Number.isSafeInteger(chainId) || chainId <= 0) return undefined;",
  );
  ts.push("  return chainById[chainId];");
  ts.push("}");

  return ts.join("\n");
}

function generateGoCode(chains: ChainData[], symbols: Symbols): string {
  const go: string[] = [];

  go.push(
    "// This file is auto-generated from ethereum-lists/chains and DefiLlama/chainlist",
  );
  go.push("// Do not edit manually - run `bun run generate` to regenerate");
  go.push("");
  go.push("package chains");
  go.push("");

  // Generate types
  go.push("type NativeCurrency struct {");
  go.push('\tName     string `json:"name"`');
  go.push('\tSymbol   string `json:"symbol"`');
  go.push('\tDecimals uint8  `json:"decimals"`');
  go.push("}");
  go.push("");

  go.push("type Explorer struct {");
  go.push('\tName     string  `json:"name"`');
  go.push('\tURL      string  `json:"url"`');
  go.push('\tStandard *string `json:"standard,omitempty"`');
  go.push("}");
  go.push("");

  go.push("type Chain struct {");
  go.push('\tName           string           `json:"name"`');
  go.push('\tChain          string           `json:"chain"`');
  go.push('\tChainID        uint64           `json:"chainId"`');
  go.push('\tNetworkID      uint64           `json:"networkId"`');
  go.push('\tShortName      string           `json:"shortName"`');
  go.push('\tRPC            []string         `json:"rpc"`');
  go.push('\tNativeCurrency NativeCurrency   `json:"nativeCurrency"`');
  go.push('\tInfoURL        *string          `json:"infoURL,omitempty"`');
  go.push('\tExplorers      []Explorer       `json:"explorers,omitempty"`');
  go.push("}");
  go.push("");

  // Generate chain ID constants
  go.push("// Chain IDs");
  go.push("const (");
  for (const chain of chains) {
    go.push(`\t${symbols.get(chain).id} uint64 = ${chain.chainId}`);
  }
  go.push(")");
  go.push("");

  // Generate chain variables
  go.push("// Chain constants");
  for (const chain of chains) {
    const { record: constName } = symbols.get(chain);
    go.push(`var ${constName} = Chain{`);
    go.push(`\tName:      "${escapeString(chain.name)}",`);
    go.push(`\tChain:     "${escapeString(chain.chain)}",`);
    go.push(`\tChainID:   ${chain.chainId},`);
    go.push(`\tNetworkID: ${chain.networkId ?? chain.chainId},`);
    go.push(`\tShortName: "${escapeString(chain.shortName)}",`);

    // RPC array
    const rpcs = httpRpcs(chain);
    if (rpcs.length > 0) {
      go.push(`\tRPC: []string{`);
      for (const rpc of rpcs) {
        go.push(`\t\t"${escapeString(rpc)}",`);
      }
      go.push(`\t},`);
    } else {
      go.push(`\tRPC: []string{},`);
    }

    // Native currency
    go.push(`\tNativeCurrency: NativeCurrency{`);
    go.push(`\t\tName:     "${escapeString(chain.nativeCurrency.name)}",`);
    go.push(`\t\tSymbol:   "${escapeString(chain.nativeCurrency.symbol)}",`);
    go.push(`\t\tDecimals: ${chain.nativeCurrency.decimals},`);
    go.push(`\t},`);

    // Info URL
    if (chain.infoURL) {
      const infoURL = escapeString(chain.infoURL);
      go.push(`\tInfoURL: &[]string{"${infoURL}"}[0],`);
    }

    // Explorers
    if (chain.explorers && chain.explorers.length > 0) {
      go.push(`\tExplorers: []Explorer{`);
      for (const explorer of chain.explorers) {
        go.push(`\t\t{`);
        go.push(`\t\t\tName: "${escapeString(explorer.name)}",`);
        go.push(`\t\t\tURL:  "${escapeString(explorer.url)}",`);
        if (explorer.standard) {
          go.push(
            `\t\t\tStandard: &[]string{"${escapeString(explorer.standard)}"}[0],`,
          );
        }
        go.push(`\t\t},`);
      }
      go.push(`\t},`);
    }

    go.push("}");
    go.push("");
  }

  for (const { id, record, target } of symbols.aliases) {
    if (id) go.push(`const ${id} = ${target.id}`);
    if (record) go.push(`var ${record} = ${target.record}`);
  }
  go.push("");

  // Generate AllChains slice
  go.push("// AllChains contains all chain configurations");
  go.push("var AllChains = []Chain{");
  for (const chain of chains) {
    const { record: constName } = symbols.get(chain);
    go.push(`\t${constName},`);
  }
  go.push("}");
  go.push("");

  // Generate lookup function (O(log n) binary search on strictly sorted AllChains)
  go.push("// GetChainByID returns a chain by its chain ID");
  go.push("func GetChainByID(chainID uint64) *Chain {");
  go.push("\tlow, high := 0, len(AllChains)");
  go.push("\tfor low < high {");
  go.push("\t\tmid := low + (high-low)/2");
  go.push("\t\tif AllChains[mid].ChainID == chainID {");
  go.push("\t\t\treturn &AllChains[mid]");
  go.push("\t\t}");
  go.push("\t\tif AllChains[mid].ChainID < chainID {");
  go.push("\t\t\tlow = mid + 1");
  go.push("\t\t} else {");
  go.push("\t\t\thigh = mid");
  go.push("\t\t}");
  go.push("\t}");
  go.push("\treturn nil");
  go.push("}");
  go.push("");

  // Generate chain ID map
  go.push("// ChainByID is a map of chain ID to Chain");
  go.push("var ChainByID = func() map[uint64]*Chain {");
  go.push("\tm := make(map[uint64]*Chain)");
  go.push("\tfor i := range AllChains {");
  go.push("\t\tm[AllChains[i].ChainID] = &AllChains[i]");
  go.push("\t}");
  go.push("\treturn m");
  go.push("}()");

  return go.join("\n");
}

function escapeString(value: string): string {
  return value.replace(/["\\\u0000-\u001f\u007f]/g, (character) => {
    if (character === '"' || character === "\\") return `\\${character}`;
    if (character === "\n") return "\\n";
    if (character === "\r") return "\\r";
    if (character === "\t") return "\\t";
    return `\\x${character.charCodeAt(0).toString(16).padStart(2, "0")}`;
  });
}

function run(command: string[], stdin?: string): string {
  const result = Bun.spawnSync(command, {
    cwd: root,
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
    stderr: "inherit",
  });
  const output = result.stdout.toString();
  if (result.exitCode !== 0) throw new Error(`${command[0]} failed\n${output}`);
  return output;
}

const args = Bun.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
  throw new Error("Usage: bun run generate [--check]");
}
const check = args[0] === "--check";

async function generate(publish?: (files: Record<string, string>) => void) {
  const compatibility: History = await Bun.file(
    join(root, "data/compatibility.json"),
  ).json();
  const ethereumLists = parseSnapshot(
    await Bun.file(join(root, "data/ethereum-lists.json")).json(),
  );
  const snapshot = parseSnapshot(
    await Bun.file(join(root, "data/chainlist.json")).json(),
  );
  const legacy = parseSnapshot(compatibility);
  for (const layer of [legacy, ethereumLists, snapshot])
    assertNoTemplateRpcs(layer.chains);
  const byId = new Map(legacy.chains.map((chain) => [chain.chainId, chain]));
  for (const chain of ethereumLists.chains) byId.set(chain.chainId, chain);
  for (const chain of snapshot.chains) byId.set(chain.chainId, chain);
  const chains = Array.from(byId.values()).sort(
    (left, right) => left.chainId - right.chainId,
  );
  const { symbols, owners } = planSymbols(root, byId, compatibility);
  let outputs: Record<string, string>;
  const scratch = await mkdtemp(join(tmpdir(), "chains-generate-"));
  try {
    const typescript = generateTypeScriptCode(chains, symbols("ts"));
    await Bun.write(join(scratch, "chains.ts"), typescript);
    await Bun.write(
      join(scratch, "tsconfig.json"),
      JSON.stringify({
        extends: join(root, "tsconfig.build.json"),
        compilerOptions: { rootDir: ".", outDir: "out" },
        include: ["chains.ts"],
      }),
    );
    run([
      process.execPath,
      join(root, "node_modules/typescript/bin/tsc"),
      "-p",
      join(scratch, "tsconfig.json"),
    ]);
    outputs = {
      "src/chains.ts": typescript,
      "src/chains.js": await Bun.file(join(scratch, "out/chains.js")).text(),
      "src/chains.d.ts": await Bun.file(
        join(scratch, "out/chains.d.ts"),
      ).text(),
      "src/chains.zig": run(
        ["zig", "fmt", "--stdin"],
        generateZigCode(chains, symbols("zig")),
      ),
      "src/chains.go": run(["gofmt"], generateGoCode(chains, symbols("go"))),
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  if (owners) {
    outputs["data/compatibility.json"] =
      `${JSON.stringify({ ...compatibility, symbolOwners: owners }, null, 2)}\n`;
  }
  if (publish) {
    publish(outputs);
  } else {
    const stale: string[] = [];
    for (const [name, output] of Object.entries(outputs)) {
      const file = Bun.file(join(root, name));
      if (!(await file.exists()) || (await file.text()) !== output)
        stale.push(name);
    }
    if (stale.length)
      throw new Error(`Run bun run generate to refresh: ${stale.join(", ")}`);
  }
  console.log(
    `${check ? "Verified" : "Generated"} ${chains.length} chain constants from ethereum-lists@${ethereumLists.revision.slice(0, 12)} + chainlist@${snapshot.revision.slice(0, 12)}`,
  );
}

if (check) await generate();
else await withWriter(root, generate);
