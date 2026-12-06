import { Glob } from "bun";
import { appendFileSync, readFileSync } from "fs";

const out = process.env.UPHILL_METRICS;
if (!out) {
  console.error("UPHILL_METRICS is not set");
  process.exit(1);
}

// Hand-written sources only: src/chains.* are generated from data/*.json.
const files = [
  "index.ts",
  "build.zig",
  ...new Glob("scripts/*.{ts,py}").scanSync("."),
  ...new Glob("tests/*.ts").scanSync("."),
  ...new Glob("bench/*.ts").scanSync("."),
  ...new Glob("cmd/**/*.go").scanSync("."),
  ...new Glob("verify/smt/*.py").scanSync("."),
  ...[...new Glob("src/*.{zig,go}").scanSync(".")].filter(
    (file) => !/^src\/chains\.(?:zig|go)$/.test(file),
  ),
  ...[...new Glob("formal/**/*.lean").scanSync(".")].filter(
    (file) => !file.includes(".lake/"),
  ),
].sort();

const lines = files.map(
  (file) =>
    `file-lines ${file} ${readFileSync(file, "utf8").split("\n").length}`,
);
appendFileSync(out, lines.join("\n") + "\n");
