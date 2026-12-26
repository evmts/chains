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
