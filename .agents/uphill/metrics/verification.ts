import { Glob } from "bun";
import { appendFileSync, readFileSync } from "fs";

const out = process.env.UPHILL_METRICS;
if (!out) {
  console.error("UPHILL_METRICS is not set");
  process.exit(1);
}

const lines: string[] = [];
const q = (s: string) => JSON.stringify(s);

// Strip nested Lean `/- ... -/` block comments while preserving line numbers.
function stripLeanBlockComments(src: string): string {
  let result = "";
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    const next = src[i + 1];
    if (ch === "/" && next === "-") {
      depth++;
      result += "  ";
      i++;
    } else if (depth > 0 && ch === "-" && next === "/") {
      depth--;
      result += "  ";
      i++;
    } else if (depth > 0) {
      result += ch === "\n" ? "\n" : " ";
    } else {
      result += ch;
    }
  }
  return result;
}

// 1. Lean proofs in formal/
const leanFiles = [...new Glob("formal/**/*.lean").scanSync(".")]
  .filter((file) => !file.includes(".lake/"))
  .sort();
let theorems = 0;
for (const file of leanFiles) {
  const code = stripLeanBlockComments(readFileSync(file, "utf8")).split("\n");
  let hit: string | null = null;
  for (let i = 0; i < code.length; i++) {
    const line = code[i]!.replace(/--.*$/, "").replace(
      /"(?:\\.|[^"\\])*"/g,
      '""',
    );
    if (/^\s*(?:theorem|lemma)\s+/.test(line)) theorems++;
    if (hit) continue;
    if (/\b(?:sorry|admit|native_decide)\b/.test(line))
      hit = `line ${i + 1}: unproved or unchecked proof step`;
    else if (/^\s*axiom\s+/.test(line))
      hit = `line ${i + 1}: custom axiom declaration`;
  }
  lines.push(
    hit
      ? `lean-no-sorry ${file} fail note ${q(hit)}`
      : `lean-no-sorry ${file} pass`,
  );
}
lines.push(`lean-theorems ${theorems}`);

// 2. Source-pinned SMT-LIB2 proofs (vacuity companions and regenerated
//    registry-instance proofs live in subdirectories and are not counted).
const smtFiles = [...new Glob("verify/smt/proofs/*.smt2").scanSync(".")];
lines.push(`smt-proofs ${smtFiles.length}`);

// 3. Source pins
const pins = JSON.parse(readFileSync("verify/smt/model_pins.json", "utf8"));
lines.push(`smt-source-pins ${Object.keys(pins).length}`);

// 4. Pin and proof-file drift (no solver involved)
const drift = Bun.spawnSync(
  ["python3", "verify/smt/run_smt_suite.py", "--check-pins"],
  { stdout: "pipe", stderr: "pipe" },
);
if (drift.exitCode === 0) {
  lines.push("smt-pin-drift verify/smt/model_pins.json pass");
} else {
  const first =
    drift.stdout
      .toString()
      .split("\n")
      .find((line) => line.startsWith("FAIL")) ?? "drift check failed";
  lines.push(`smt-pin-drift verify/smt/model_pins.json fail note ${q(first)}`);
}

appendFileSync(out, lines.join("\n") + "\n");
