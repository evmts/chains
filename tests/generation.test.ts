import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseSnapshot } from "../scripts/chainlist";

const root = join(import.meta.dir, "..");

function run(cwd: string, ...cmd: string[]) {
  const result = Bun.spawnSync(cmd, { cwd });
  if (result.exitCode !== 0)
    throw new Error(result.stdout.toString() + result.stderr.toString());
}

test("the Zig manifest alone delivers every embedded test fixture", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chains-zig-"));
  try {
    const manifest = await Bun.file(join(root, "build.zig.zon")).text();
    const paths = manifest.split(".paths = .{")[1]!.split("},")[0]!;
    for (const [, path] of paths.matchAll(/^\s*"([^"]+)",/gm)) {
      await cp(join(root, path!), join(dir, path!), { recursive: true });
    }
    run(dir, "zig", "build", "test");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);

test("real generation preserves historical symbols across overlay changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chains-fixture-"));
  try {
    for (const path of ["scripts", "tsconfig.json", "tsconfig.build.json"])
      await cp(join(root, path), join(dir, path), { recursive: true });
    await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    await mkdir(join(dir, "data"));
    await mkdir(join(dir, "src"));
    const snapshot = async (name: string) =>
      parseSnapshot(await Bun.file(join(root, "data", name + ".json")).json());
    const base = await snapshot("ethereum-lists");
    const overlay = await snapshot("chainlist");
    const chain = (chainId: number, shortName: string) => ({
      ...base.chains[0]!,
      name: "Fixture Network",
      chainId,
      shortName,
    });
    const write = (name: string, value: unknown) =>
      Bun.write(join(dir, "data", name + ".json"), JSON.stringify(value));
    const read = (name: string) =>
      Bun.file(join(dir, "src", "chains." + name)).text();
    const generate = (...args: string[]) =>
      run(dir, process.execPath, "scripts/generate.ts", ...args);
    const rows = base.chains.filter((c) =>
      [14, 30303, 33002, 42161].includes(c.chainId),
    );
    const legacy = {
      revision: base.revision,
      chains: [chain(2, "legacy")],
      shortNames: {
        7890: ["pcn", "pc", "pcn"],
        30303: "Ethiq",
        33002: ["zero-interop", "zero_evm"],
        61: "old",
      },
    };
    await write("compatibility", legacy);
    await write("chainlist", {
      ...overlay,
      chains: [
        overlay.chains.find((c) => c.chainId === 14)!,
        chain(61, ""),
        chain(62, "⚡"),
        chain(7890, "new"),
        chain(142161, "arb"),
      ],
    });
    // Start from published declarations so the existing owner wins even
    // when the incoming chain has a smaller ID (arb14 + 2161).
    for (const ext of ["ts", "go", "zig"]) {
      const path = "src/chains." + ext;
      await cp(join(root, path), join(dir, path));
    }
    const withCollision = [rows[0]!, chain(2161, "arb14"), ...rows.slice(1)];
    await write("ethereum-lists", { ...base, chains: withCollision });
    generate();
    generate("--check");
    const ts = await read("ts");
    const go = await read("go");
    const zig = await read("zig");
    for (const old of ["pc", "pcn"]) {
      const title = old === "pc" ? "Pc" : "Pcn";
      const upper = old.toUpperCase();
      expect(ts).toContain(`export const ${old}7890 = new7890;`);
      expect(ts).toContain(`CHAIN_ID_${upper}7890 = CHAIN_ID_NEW7890;`);
      expect(go).toContain(`var ${title}7890 = New7890`);
      expect(go).toContain(`ChainID${upper}7890 = ChainIDNEW7890`);
      expect(zig).toContain(`pub const ${old}_7890 = new_7890;`);
      expect(zig).toContain(`CHAIN_ID_${upper}_7890 = CHAIN_ID_NEW_7890;`);
    }
    expect(ts).toContain("export const old61 = fixtureNetwork61;");
    expect(ts).toContain("export const chain62: Chain");
    expect(ts).toContain("export const CHAIN_ID_ARB142161 = 42161;");
    expect(ts).toContain("export const arb142161: Chain");
    expect(go).toMatch(/ChainIDARB142161\s+uint64 = 42161/);
    expect(go).toContain("var Arb142161 = Chain{");
    for (const id of [2161, 142161]) {
      expect(ts).toContain(`arb142161__record_${id}_compat: Chain`);
      expect(go).toContain(`Arb142161__record_${id}_compat = Chain{`);
      expect(ts).toContain(`CHAIN_ID_ARB142161__id_${id}_compat = ${id};`);
      expect(go).toMatch(
        new RegExp(`ChainIDARB142161__id_${id}_compat\\s+uint64 = ${id}`),
      );
    }
    expect(zig).toContain("pub const Ethiq_30303 = ethiq_30303;");
    expect(go).toContain("var Old61 = FixtureNetwork61");
    expect(zig).toContain("pub const old_61 = Fixture_Network_61;");
    await Bun.write(
      join(dir, "consumer.zig"),
      `const chains = @import("src/chains.zig");
test "both explorer names survive without metadata" {
    try @import("std").testing.expect(chains.zero_evm_33002_explorers.len == 0);
    try @import("std").testing.expect(chains.zero_interop_33002_explorers.len == 0);
    try @import("std").testing.expect(chains.Ethiq_30303.chain_id == 30303);
}`,
    );
    run(dir, "zig", "test", "consumer.zig");
    run(dir, "go", "test", "src/chains.go");

    // Rebuild from snapshots alone after the first collision.
    await rm(join(dir, "src"), { recursive: true });
    await mkdir(join(dir, "src"));
    generate();
    expect(await read("ts")).toBe(ts);
    expect(await read("go")).toBe(go);
    expect(await read("zig")).toBe(zig);

    const hidden = { ...rows[0]!, rpc: ["https://example.org/{KEY}"] };
    await write("ethereum-lists", { ...base, chains: [hidden] });
    expect(() => generate()).toThrow("Template RPC");
    expect(await read("ts")).toBe(ts);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);

// Keep every generation run in a private workspace. Even the negative
// cases can inspect all output files without touching the checkout.
async function withCatalog(
  check: (fixture: {
    dir: string;
    write: (name: string, value: unknown) => Promise<number>;
    generate: (...args: string[]) => void;
    read: (extension: string) => Promise<string>;
  }) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "chains-local-catalog-"));
  try {
    for (const path of ["scripts", "tsconfig.json", "tsconfig.build.json"])
      await cp(join(root, path), join(dir, path), { recursive: true });
    await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    await mkdir(join(dir, "src"));
    await mkdir(join(dir, "data"));
    const write = (name: string, value: unknown) =>
      Bun.write(join(dir, "data", name + ".json"), JSON.stringify(value));
    const generate = (...args: string[]) =>
      run(dir, process.execPath, "scripts/generate.ts", ...args);
    const read = (extension: string) =>
      Bun.file(join(dir, "src", "chains." + extension)).text();
    await write("compatibility", {
      revision,
      chains: [row(2), row(5)],
      shortNames: { 5: ["prior", "before"] },
    });
    await write("ethereum-lists", {
      revision,
      chains: [
        row(3),
        { ...row(5), infoURL: "https://old.example", obsolete: true },
      ],
    });
    await write("chainlist", {
      revision,
      chains: [
        row(1),
        {
          ...row(5),
          name: "Winner",
          networkId: 0,
          rpc: [
            "wss://socket.example",
            "https://rpc.example",
            "http://fallback.example",
          ],
          metadata: { region: "east" },
        },
        row(Number.MAX_SAFE_INTEGER),
      ],
    });
    await check({ dir, write, generate, read });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const revision = "b".repeat(40);
function row(chainId: number) {
  return {
    chainId,
    chain: "FIX",
    name: "Fixture " + chainId,
    shortName: "net",
    nativeCurrency: { name: "Coin", symbol: "C", decimals: 18 },
    rpc: [],
  };
}

test("fresh JavaScript consumer sees sorted unique IDs and complete overlay replacement", async () => {
  await withCatalog(async ({ dir, generate }) => {
    generate();
    await Bun.write(
      join(dir, "consume.mjs"),
      `
    import assert from "node:assert/strict";
    import { allChains, getChainById, chainById, net5, prior5, before5, CHAIN_ID_PRIOR5 } from "./src/chains.js";
    assert.deepEqual(allChains.map(c=>c.chainId), [1,2,3,5,Number.MAX_SAFE_INTEGER]);
    assert.equal(getChainById(4), undefined);
    assert.equal(getChainById(Number.MAX_SAFE_INTEGER), allChains.at(-1));
    assert.equal(prior5, net5);
    assert.equal(before5, chainById[CHAIN_ID_PRIOR5]);
    assert.equal(net5.name,"Winner");
    assert.equal(net5.networkId,0);
    assert.deepEqual(net5.metadata,{region:"east"});
    assert.equal(Object.hasOwn(net5, "obsolete"), false);
    assert.equal(Object.hasOwn(net5, "infoURL"), false);
    assert.equal(Object.hasOwn(getChainById(2),"networkId"), false);
    assert.equal(net5.rpc[0],"wss://socket.example");
   `,
    );
    run(dir, process.execPath, "--no-install", "consume.mjs");
  });
}, 120000);

test("fresh Go consumer uses HTTP endpoints, default network IDs and lossless large integers", async () => {
  await withCatalog(async ({ dir, generate }) => {
    generate();
    await Bun.write(
      join(dir, "src", "consumer_test.go"),
      `
package chains
import ("reflect";"testing")
func TestGenerated(t *testing.T) {
 c:=GetChainByID(ChainIDPRIOR5)
 if c==nil||c!=ChainByID[5]||c.NetworkID!=0||!reflect.DeepEqual(*c,Before5){t.Fatalf("unexpected alias result: %#v",c)}
 if !reflect.DeepEqual(c.RPC,[]string{"https://rpc.example","http://fallback.example"}){t.Fatal(c.RPC)}
 if GetChainByID(2).NetworkID!=2 || GetChainByID(4)!=nil || GetChainByID(9007199254740991)==nil {t.Fatal("lookup boundary or network default")}
 if Net2.RPC==nil || Net2.InfoURL!=nil {t.Fatal("empty RPC or optional infoURL")}
}
`,
    );
    run(dir, "go", "test", "src/chains.go", "src/consumer_test.go");
  });
}, 120000);

test("fresh Zig consumer resolves historical RPC arrays and missing explorer metadata", async () => {
  await withCatalog(async ({ dir, generate }) => {
    generate();
    await Bun.write(
      join(dir, "consumer.zig"),
      `
const c = @import("src/chains.zig");
const check = @import("std").testing;
test "lookup" {
    const chain = c.getChainById(c.CHAIN_ID_PRIOR_5).?;
    try check.expect(chain.network_id == 0 and chain.info_url == null);
    try check.expect(c.before_5_explorers.len == 0);
    try check.expect(c.prior_5_rpcs.len == 2);
    try check.expectEqualStrings("https://rpc.example", c.prior_5_rpcs[0]);
    try check.expect(c.getChainById(2).?.network_id == 2);
    try check.expect(c.getChainById(4) == null);
    try check.expect(c.getChainById(9007199254740991).?.chain_id == 9007199254740991);
}
`,
    );
    run(dir, "zig", "test", "consumer.zig");
  });
}, 120000);

test("check mode lists every missing artifact and writes none", async () => {
  await withCatalog(async ({ dir, generate }) => {
    expect(() => generate("--check")).toThrow(
      "src/chains.ts, src/chains.js, src/chains.d.ts, src/chains.zig, src/chains.go",
    );
    for (const ext of ["ts", "js", "d.ts", "zig", "go"])
      expect(await Bun.file(join(dir, "src", "chains." + ext)).exists()).toBe(
        false,
      );
  });
}, 120000);

test("check mode reports only stale generated artifacts and regeneration repairs them", async () => {
  await withCatalog(async ({ dir, generate, read }) => {
    generate();
    const original = await read("js");
    await Bun.write(join(dir, "src", "chains.js"), "stale");
    await rm(join(dir, "src", "chains.d.ts"));
    expect(() => generate("--check")).toThrow(
      "refresh: src/chains.js, src/chains.d.ts",
    );
    expect(await read("js")).toBe("stale");
    generate();
    expect(await read("js")).toBe(original);
    generate("--check");
  });
}, 120000);

test("invalid lower-layer records leave all previously published artifacts untouched", async () => {
  await withCatalog(async ({ write, generate, read }) => {
    generate();
    const outputs = ["ts", "js", "d.ts", "zig", "go"];
    const original = await Promise.all(outputs.map(read));
    await write("compatibility", {
      revision,
      chains: [{ ...row(5), rpc: ["https://example.org/{key}"] }],
      shortNames: {},
    });
    expect(() => generate()).toThrow("Template RPC");
    expect(await Promise.all(outputs.map(read))).toEqual(original);
  });
}, 120000);

test("orphaned compatibility aliases fail before generating any declaration", async () => {
  await withCatalog(async ({ dir, write, generate }) => {
    await write("compatibility", {
      revision,
      chains: [row(2)],
      shortNames: { 999: "lost" },
    });
    expect(() => generate()).toThrow(
      "Missing chain 999 for compatibility alias",
    );
    expect(await Bun.file(join(dir, "src/chains.d.ts")).exists()).toBe(false);
  });
}, 120000);

test("generator rejects out-of-order overlay snapshots rather than silently sorting them", async () => {
  await withCatalog(async ({ write, generate }) => {
    await write("chainlist", { revision, chains: [row(17), row(9)] });
    expect(() => generate()).toThrow("Duplicate or out-of-order chain ID 9");
  });
}, 120000);

test("generator rejects unsupported argument combinations before catalog access", async () => {
  await withCatalog(async ({ dir, generate }) => {
    await rm(join(dir, "data/chainlist.json"));
    expect(() => generate("--check", "--write")).toThrow(
      "Usage: bun run generate [--check]",
    );
  });
}, 120000);

test("quoted names and control characters survive generated string literals", async () => {
  await withCatalog(async ({ write, generate, dir, read }) => {
    const name =
      'A "quoted" label\nwith\ttabs\\and\u0001controls\u2028line\u2029end';
    await write("chainlist", { revision, chains: [{ ...row(5), name }] });
    generate();
    await Bun.write(
      join(dir, "consumer.mjs"),
      `import assert from "node:assert/strict";import { net5 } from "./src/chains.js";assert.equal(net5.name,${JSON.stringify(name)});`,
    );
    run(dir, process.execPath, "--no-install", "consumer.mjs");
    for (const ext of ["go", "zig"]) {
      expect(await read(ext)).toContain(
        String.raw`A \"quoted\" label\nwith\ttabs\\and\x01controls`,
      );
    }
    // Compare UTF-8 bytes without relying on either target's literal escaping.
    const bytes = new TextEncoder().encode(name).join(", ");
    await Bun.write(
      join(dir, "src", "consumer_test.go"),
      `package chains
import "testing"
func TestName(t *testing.T) {
    if got := GetChainByID(5).Name; got != string([]byte{${bytes}}) {
        t.Fatalf("unexpected name: %q", got)
    }
}`,
    );
    run(dir, "go", "test", "src/chains.go", "src/consumer_test.go");
    await Bun.write(
      join(dir, "consumer.zig"),
      `const chains = @import("src/chains.zig");
test "generated name" {
    const expected = [_]u8{ ${bytes} };
    try @import("std").testing.expectEqualStrings(&expected, chains.getChainById(5).?.name);
}`,
    );
    run(dir, "zig", "test", "consumer.zig");
  });
}, 120000);
