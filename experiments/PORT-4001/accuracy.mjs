// node accuracy.mjs <repo root> [seed]   Prints JSON.
// Baseline: the lookup skills/tevm-chains/SKILL.md documents, a
// case-insensitive substring filter over allChains in chain ID order.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { columns } from "./build.mjs";
import { createResolver, normalize } from "./resolve.mjs";

const [repo, seed = "1"] = process.argv.slice(2);
const { allChains } = await import(
  pathToFileURL(resolve(repo, "src/chains.js")).href
);

let state = Number(seed) >>> 0;
const random = (n) => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
const letter = () => String.fromCharCode(97 + random(26));
function typo(text) {
  for (;;) {
    const at = random(text.length);
    const kind = random(4);
    const out =
      kind === 0
        ? text.slice(0, at) + text.slice(at + 1)
        : kind === 1
          ? text.slice(0, at) + letter() + text.slice(at)
          : kind === 2
            ? text.slice(0, at) + letter() + text.slice(at + 1)
            : text.slice(0, at) +
              (text[at + 1] ?? "") +
              text[at] +
              text.slice(at + 2);
    if (normalize(out) !== normalize(text)) return out;
  }
}

const ids = allChains.map((c) => c.chainId);
const find = createResolver({ ids, ...columns(allChains) });
const shuffled = createResolver({
  ids: [...ids.slice(1631), ...ids.slice(0, 1631)],
  ...columns(allChains),
});
const documented = (query) => {
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return allChains
    .filter((c) => pattern.test(c.name))
    .slice(0, 5)
    .map((c) => c.chainId);
};
const engines = {
  documented,
  resolver: (query) => find(query).matches,
  shuffledIndex: (query) => shuffled(query).matches,
};

const byName = new Map();
for (const c of allChains) {
  const key = normalize(c.name);
  byName.set(key, [...(byName.get(key) ?? []), c.chainId]);
}
const sameName = (c) => byName.get(normalize(c.name));
const long = allChains.filter((c) => normalize(c.name).length >= 4);
const holdout = JSON.parse(
  readFileSync(new URL("holdout.json", import.meta.url), "utf8"),
);
const sets = {
  exactName: allChains.map((c) => [c.name, sameName(c)]),
  oneTypo: long.map((c) => [typo(normalize(c.name)), sameName(c)]),
  holdout: Object.entries(holdout).map(([query, id]) => [query, [id]]),
};
const report = { seed: Number(seed) };
for (const [set, cases] of Object.entries(sets)) {
  report[set] = { n: cases.length };
  for (const [name, engine] of Object.entries(engines)) {
    let top1 = 0;
    let top5 = 0;
    const missed = [];
    for (const [query, want] of cases) {
      const got = engine(query);
      if (want.includes(got[0])) top1++;
      else missed.push([query, want[0], got[0] ?? null]);
      if (got.some((id) => want.includes(id))) top5++;
    }
    report[set][name] = {
      top1: +((100 * top1) / cases.length).toFixed(1),
      top5: +((100 * top5) / cases.length).toFixed(1),
      ...(set === "holdout" && name === "resolver" ? { missed } : {}),
    };
  }
}
const nonsense = Array.from({ length: 2000 }, () =>
  Array.from({ length: 6 + random(9) }, letter).join(""),
);
report.nonsense = { n: nonsense.length };
for (const name of ["documented", "resolver"])
  report.nonsense[name] = nonsense.filter((q) => engines[name](q).length).length;
console.log(JSON.stringify(report, null, 1));
