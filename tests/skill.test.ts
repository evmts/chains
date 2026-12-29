// Run every TypeScript example in the README and skill against the entry
// point the package exports. Each skill constant must exist in the generated
// TypeScript, Zig and Go sources with the chain ID the skill gives.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as chains from "../index";

const root = join(import.meta.dir, "..");
const skillPath = "skills/tevm-chains/SKILL.md";
const skill = await Bun.file(join(root, skillPath)).text();
const readme = await Bun.file(join(root, "README.md")).text();
const zigSource = await Bun.file(join(root, "src/chains.zig")).text();
const goSource = await Bun.file(join(root, "src/chains.go")).text();
const manifest = (await Bun.file(join(root, "package.json")).json()) as {
  exports: { ".": { default: string } };
  files: string[];
  packageManager: string;
};
const exported: Record<string, unknown> = chains;

function codeBlocks(text: string, language: string): string[] {
  const fence = new RegExp("```" + language + "\\n([\\s\\S]*?)```", "g");
  return [...text.matchAll(fence)].map((match) => match[1] ?? "");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("skill front matter names the skill after its directory", () => {
  const frontMatter = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? "";
  const name = /^name: (.+)$/m.exec(frontMatter)?.[1];
  const description = /^description: (.+)$/m.exec(frontMatter)?.[1] ?? "";
  expect(name).toBe("tevm-chains");
  expect(skillPath).toBe(`skills/${name}/SKILL.md`);
  expect(description.length).toBeGreaterThan(80);
  expect(description.length).toBeLessThanOrEqual(1024);
});

test("every TypeScript example in the skill prints what its comments say", () =>
  checkExamples(skill, 4));

test("the README TypeScript examples print their documented results", () =>
  checkExamples(readme, 1));

async function checkExamples(page: string, minimum: number) {
  const entry = join(root, manifest.exports["."].default);
  const blocks = codeBlocks(page, "ts");
  expect(blocks.length).toBeGreaterThanOrEqual(minimum);

  const scratch = await mkdtemp(join(tmpdir(), "chains-skill-"));
  try {
    for (const [index, block] of blocks.entries()) {
      const logs = block
        .split("\n")
        .filter((line) => line.startsWith("console.log("));
      const expected = logs.map(
        (line) => /\); \/\/ (.+)$/.exec(line)?.[1] ?? null,
      );
      expect(expected.length).toBeGreaterThan(0);
      expect(expected).not.toContain(null);
      expect(block).toContain('from "@tevm/chains"');

      const file = join(scratch, `example-${index}.ts`);
      await Bun.write(
        file,
        block.replaceAll('"@tevm/chains"', JSON.stringify(entry)),
      );
      const result = Bun.spawnSync([process.execPath, file], {
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(result.stderr.toString()).toBe("");
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString().trimEnd().split("\n")).toEqual(
        expected as string[],
      );
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

test("the constants table matches the TypeScript, Zig and Go sources", () => {
  const rows = [
    ...skill.matchAll(
      /^\|\s*(\d+) \| ([^|]+?)\s*\| `(CHAIN_ID_\w+)`\s*\| `(\w+)`\s*\| `(CHAIN_ID_\w+)`\s*\| `(ChainID\w+)`\s*\|$/gm,
    ),
  ];
  expect(rows.length).toBeGreaterThanOrEqual(6);
  for (const row of rows) {
    const [, idText, name, tsId, tsRecord, zigId, goId] = row as unknown as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const id = Number(idText);
    const chain = chains.getChainById(id);
    expect(chain?.name).toBe(name);
    expect(exported[tsId]).toBe(id);
    expect(exported[tsRecord]).toBe(chain);
    expect(zigSource).toMatch(
      new RegExp(`^pub const ${escapeRegExp(zigId)}: u64 = ${id};$`, "m"),
    );
    expect(goSource).toMatch(
      new RegExp(`^\\t${escapeRegExp(goId)}\\s+uint64 = ${id}$`, "m"),
    );
  }
});

test("Zig and Go examples use only declared identifiers", () => {
  const zig = codeBlocks(skill, "zig").join("\n");
  const zigIds = [...zig.matchAll(/\bCHAIN_ID_\w+/g)].map((match) => match[0]);
  expect(zigIds.length).toBeGreaterThan(0);
  for (const id of zigIds) {
    expect(zigSource).toMatch(
      new RegExp(`^pub const ${escapeRegExp(id)}: u64 = \\d+;$`, "m"),
    );
  }
  expect(zig).toContain("chains.getChainById(");
  expect(zigSource).toContain("pub fn getChainById(chain_id: u64) ?Chain {");
  for (const field of [
    "chain_id",
    "short_name",
    "native_currency",
    "info_url",
  ]) {
    expect(skill).toContain(`\`${field}\``);
    expect(zigSource).toMatch(new RegExp(`^    ${field}: `, "m"));
  }

  const go = codeBlocks(skill, "go").join("\n");
  const goIds = [...go.matchAll(/\bChainID[A-Z0-9]\w*/g)].map(
    (match) => match[0],
  );
  expect(goIds.length).toBeGreaterThan(0);
  for (const id of goIds) {
    expect(goSource).toMatch(
      new RegExp(`^\\t${escapeRegExp(id)}\\s+uint64 = \\d+$`, "m"),
    );
  }
  expect(go).toContain("chains.GetChainByID(");
  expect(goSource).toContain("func GetChainByID(chainID uint64) *Chain {");
  expect(goSource).toMatch(/^var ChainByID = /m);
  expect(goSource).toMatch(/^var AllChains = /m);
});

test("the grep recipe finds the constant it shows", () => {
  const recipe =
    /grep -m1 '( = \d+;)' \S+\/(src\/chains\.d\.ts)\n# (.+)\n/.exec(skill);
  expect(recipe).not.toBeNull();
  const [, needle, declarations, shown] = recipe as unknown as [
    string,
    string,
    string,
    string,
  ];
  expect(manifest.files).toContain(declarations);
  const text = readFileSync(join(root, declarations), "utf8");
  const firstMatch = text.split("\n").find((line) => line.includes(needle));
  expect(firstMatch).toBe(shown);
});

test("the package and the README carry the skill", () => {
  expect(manifest.files).toContain(skillPath);
  expect(readme).toContain(`](${skillPath})`);
  expect(readme).toContain("npx skills add evmts/chains --skill tevm-chains");
  const links = [...skill.matchAll(/\]\(([^)\s]+)\)/g)].map(
    (match) => match[1] ?? "",
  );
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    // An installed skill sits outside this repository, so a relative link would not resolve.
    expect(link).toMatch(/^https:\/\//);
  }
});

test("documented toolchains follow the manifests used by CI", async () => {
  const zon = await Bun.file(join(root, "build.zig.zon")).text();
  const zig = /\.minimum_zig_version = "([^"]+)"/.exec(zon)?.[1];
  const bun = /^bun@(.+)$/.exec(manifest.packageManager)?.[1];
  expect(zig).toBeDefined();
  expect(bun).toBeDefined();
  expect(skill).toContain(`| Zig ${zig} `);
  expect(readme).toContain(`Use Zig ${zig}.`);
  expect(readme).toContain(`Install Bun ${bun}, Zig ${zig} `);
  const ci = await Bun.file(join(root, ".github/workflows/ci.yml")).text();
  expect(ci).toContain("bun-version-file: package.json");
  expect(ci).toContain(`Install Zig ${zig}`);
});
