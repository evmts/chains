import { Glob } from "bun";
import { appendFileSync, existsSync, readFileSync } from "fs";
import { dirname, join } from "path";

const out = process.env.UPHILL_METRICS;
if (!out) {
  console.error("UPHILL_METRICS is not set");
  process.exit(1);
}

const q = (s: string) => JSON.stringify(s);
const files = [
  ...new Glob("*.md").scanSync("."),
  ...new Glob("docs/**/*.md").scanSync("."),
].sort();

const lines: string[] = [];
for (const file of files) {
  const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  let broken: string | null = null;
  for (const match of text.matchAll(/!?\[[^\]]*\]\(<?([^)>\s]+)>?[^)]*\)/g)) {
    const target = match[1]!;
    if (/^(?:https?:|mailto:|#|data:)/.test(target)) continue;
    const path = target.split("#")[0]!.split("?")[0]!;
    if (path && !existsSync(join(dirname(file), path))) {
      broken = `broken link ${target}`;
      break;
    }
  }
  lines.push(
    broken
      ? `broken-links ${file} fail note ${q(broken)}`
      : `broken-links ${file} pass`,
  );
}
appendFileSync(out, lines.join("\n") + "\n");
