import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pkg from "../package.json";
import { shouldPublish } from "../scripts/release-plan";

const root = join(import.meta.dir, "..");
const workflow = (name: string) =>
  Bun.file(join(root, ".github/workflows", name + ".yml")).text();

test("a late Lean failure overrides the success marker in both jobs", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "chains-lean-"));
  try {
    for (const name of ["ci", "verify"]) {
      const text = await workflow(name);
      const step = text.split("working-directory: formal\n")[1]!;
      const script = step.split("run: |\n")[1]!.split(/\n(?= {0,8}\S)/)[0]!;
      for (const status of [0, 17]) {
        const lake = `lake() { echo "ChainsFormal audit: ok 0 sorryAx dependencies"; return ${status}; }`;
        const result = Bun.spawnSync(["bash", "-ec", lake + "\n" + script], {
          env: { PATH: "/usr/bin:/bin", RUNNER_TEMP: scratch },
        });
        expect(result.exitCode).toBe(status);
      }
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("a release retry requires the published revision and tarball", async () => {
  const sha = "a".repeat(40);
  const integrity = "sha512-fixture";
  const published = {
    name: pkg.name,
    version: pkg.version,
    gitHead: sha,
    dist: { integrity },
  };
  let publications = 0;
  let attempts = 0;
  async function release() {
    const publish = await shouldPublish(sha, integrity, async () =>
      publications
        ? Response.json(published)
        : new Response(null, { status: 404 }),
    );
    if (publish) publications++;
    if (++attempts === 1) throw new Error("release creation failed");
  }
  await expect(release()).rejects.toThrow("release creation failed");
  await release();
  expect(publications).toBe(1);
  expect(attempts).toBe(2);
  for (const change of [
    { gitHead: "b".repeat(40) },
    { gitHead: undefined },
    { dist: { integrity: "sha512-other" } },
    { version: "other" },
  ]) {
    await expect(
      shouldPublish(sha, integrity, async () =>
        Response.json({ ...published, ...change }),
      ),
    ).rejects.toThrow("does not match");
  }
  await expect(
    shouldPublish(
      sha,
      integrity,
      async () => new Response(null, { status: 503 }),
    ),
  ).rejects.toThrow("503");
  const yaml = await workflow("release");
  expect(yaml).toContain("if: steps.registry.outputs.publish == 'true'");
  expect(yaml).toContain("if: steps.registry.outputs.publish == 'false' ||");
});

test("scheduled verification fails with each missing tool", async () => {
  const steps: Record<string, string[]> = {
    "install-and-verify-generated": ["bun", "zig", "gofmt"],
    "run-ts-unit-property-e2e": ["bun"],
    "verify-zig": ["zig"],
    "verify-go-and-fuzz": ["go", "gofmt"],
    "install-deps": ["bun"],
    "check-generated-and-lint": ["bun", "zig", "gofmt"],
    "unit-property-e2e": ["bun"],
  };
  const checked = [];
  for (const name of ["chains-sync", "gardening"]) {
    const file = join(root, ".smithers/workflows", name + ".ts");
    const text = await Bun.file(file).text();
    for (const match of text.matchAll(/name: "([^"]+)",\n +run: (".*"),/g)) {
      const step = match[1]!;
      const tools = steps[step];
      if (!tools) continue;
      checked.push(step);
      for (const missing of ["", ...tools]) {
        const stubs = tools
          .filter((tool) => tool !== missing)
          .map((tool) => `${tool}() { return 0; }`)
          .join("\n");
        const cmd = stubs + "\n" + JSON.parse(match[2]!);
        const result = Bun.spawnSync(["/bin/sh", "-c", cmd], {
          env: { PATH: "/no-tools" },
        });
        expect({ step, missing, success: result.exitCode === 0 }).toEqual({
          step,
          missing,
          success: !missing,
        });
      }
    }
  }
  expect(checked.sort()).toEqual(Object.keys(steps).sort());
});

test("Uphill counts nested tests and checks overridden raw templates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chains-metrics-"));
  try {
    const output = join(dir, "result");
    for (const file of [
      "tests/differential.ts",
      "tests/fuzz.test.ts",
      "src/fuzz.zig",
      "src/bench.zig",
      "src/chains_test.go",
      "bench/run.ts",
      "SAFETY.md",
      "index.ts",
    ])
      await Bun.write(join(dir, file), "\n");
    await Bun.write(
      join(dir, "tests/scoped.test.ts"),
      'describe("suite", () => {\n  test("nested", () => {});\n});\n',
    );
    await Bun.write(
      join(dir, "data/fixture.json"),
      JSON.stringify({ chains: [{ chainId: 14, rpc: ["https://rpc/{KEY}"] }] }),
    );
    // The safety metric invokes the audit in its working directory.
    await Bun.write(join(dir, "scripts/check-safety-audit.py"), "pass\n");
    for (const name of ["testing", "safety"]) {
      const metric = join(root, ".agents/uphill/metrics", name + ".ts");
      const result = Bun.spawnSync([process.execPath, metric], {
        cwd: dir,
        env: { PATH: "/usr/bin:/bin", UPHILL_METRICS: output },
      });
      expect(result.exitCode).toBe(0);
    }
    const metrics = await Bun.file(output).text();
    expect(metrics).toContain("ts-tests 1\n");
    expect(metrics).toContain("no-template-rpcs data/fixture.json fail");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const name of ["ci", "verify", "fuzz"]) {
  for (const mode of ["partial", "empty", "failed", "missing", "success"]) {
    test(`${name} elan installation: ${mode}`, async () => {
      const text = await workflow(name);
      const step = text.split(
        "Install elan and the pinned Lean toolchain\n",
      )[1]!;
      const script = step.split("run: |\n")[1]!.split(/\n(?= {0,8}\S)/)[0]!;
      const dir = await mkdtemp(join(tmpdir(), "chains-elan-"));
      try {
        const githubPath = join(dir, "path");
        await Bun.write(githubPath, "");
        const curl = `curl() {
  while [ "$#" -gt 0 ]; do
    if [ "$1" = --output ]; then exec >"$2"; break; fi
    shift
  done
  if [ "$MODE" = empty ]; then return 0; fi
  cat <<'INSTALLER'
touch "$HOME/ran"
if [ "$MODE" = failed ]; then exit 31; fi
if [ "$MODE" != missing ]; then
  mkdir -p "$HOME/.elan/bin"
  touch "$HOME/.elan/bin/lake"
  chmod +x "$HOME/.elan/bin/lake"
fi
INSTALLER
  if [ "$MODE" = partial ]; then return 18; fi
}`;
        const result = Bun.spawnSync(["bash", "-ec", curl + "\n" + script], {
          env: {
            PATH: "/usr/bin:/bin",
            HOME: dir,
            RUNNER_TEMP: dir,
            GITHUB_PATH: githubPath,
            MODE: mode,
          },
        });
        expect({ mode, ok: result.exitCode === 0 }).toEqual({
          mode,
          ok: mode === "success",
        });
        expect(await Bun.file(join(dir, "ran")).exists()).toBe(
          !["partial", "empty"].includes(mode),
        );
        expect(await Bun.file(githubPath).text()).toBe(
          mode === "success" ? join(dir, ".elan/bin") + "\n" : "",
        );
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }
}
