import { Glob } from "bun";
import { appendFileSync, readFileSync } from "fs";

const out = process.env.UPHILL_METRICS;
if (!out) {
  console.error("UPHILL_METRICS is not set");
  process.exit(1);
}

const lines: string[] = [];
const q = (s: string) => JSON.stringify(s);

// 1. SAFETY.md drift, and the share of scopes with evidence beyond an argument
const audit = Bun.spawnSync(
  ["python3", "scripts/check-safety-audit.py", "--stats"],
  { stdout: "pipe", stderr: "pipe" },
);
const report = audit.stdout.toString();
if (audit.exitCode === 0) {
  lines.push("safety-audit-drift SAFETY.md pass");
} else {
  const first =
    report.split("\n").find((line) => line.startsWith("FAIL")) ??
    "safety audit failed";
  lines.push(`safety-audit-drift SAFETY.md fail note ${q(first)}`);
}
const safety = readFileSync("SAFETY.md", "utf8");
const registry = safety.slice(
  safety.indexOf("<!-- SAFETY_AUDIT_REGISTRY_START -->"),
  safety.indexOf("<!-- SAFETY_AUDIT_REGISTRY_END -->"),
);
const rows = registry.split("\n").filter((line) => /^\|\s*`/.test(line.trim()));
const evidenced = rows.filter((row) => /\[(?:FV|FUZZ|TEST)\]/.test(row));
lines.push(
  `safety-evidence-coverage ${rows.length ? Math.round((evidenced.length * 1000) / rows.length) / 10 : 0}`,
);

// 2. Template RPC URLs in the data snapshots
for (const file of [...new Glob("data/*.json").scanSync(".")].sort()) {
  const snapshot = JSON.parse(readFileSync(file, "utf8")) as {
    chains: { chainId: number; rpc: string[] }[];
  };
  const bad = snapshot.chains.find((chain) =>
    chain.rpc.some((rpc) => rpc.includes("{")),
  );
  lines.push(
    bad
      ? `no-template-rpcs ${file} fail note ${q(`chain ${bad.chainId} has a template RPC`)}`
      : `no-template-rpcs ${file} pass`,
  );
}

// 3. Dynamic code evaluation in production TypeScript
const production = [
  "index.ts",
  ...new Glob("scripts/*.ts").scanSync("."),
].sort();
for (const file of production) {
  const code = readFileSync(file, "utf8")
    // One pass, so the `//` in a URL does not hide the rest of its line.
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/.*$/gm, (match) =>
      match.startsWith("/") ? "" : '""',
    );
  const match = code.match(/\beval\(|\bnew Function\(|(?<![.\w])import\(/);
  lines.push(
    match
      ? `no-dynamic-code ${file} fail note ${q(`uses ${match[0]}`)}`
      : `no-dynamic-code ${file} pass`,
  );
}

appendFileSync(out, lines.join("\n") + "\n");
