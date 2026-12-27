import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("reports a truncated Lean response before running native lookups", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chains-oracle-"));
  try {
    const oracle = join(dir, "oracle");
    await writeFile(oracle, "#!/bin/sh\nprintf '#registry\\t1\\t1\\t0\\n'\n", {
      mode: 0o700,
    });
    const result = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "differential.ts")],
      {
        env: { ...process.env, CHAINS_ORACLE: oracle, DIFF_QUERIES: "1" },
        stderr: "pipe",
      },
    );
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toMatch(/Lean answered 0 of \d+ queries/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
