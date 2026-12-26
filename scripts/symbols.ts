import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ChainData } from "./chainlist";

type Language = "ts" | "go" | "zig";
type Kind = "record" | "id";
type Pair = Record<Kind, string>;
type Names = Record<Language, Pair>;
export interface History {
  shortNames: Record<string, string | string[]>;
  symbolOwners?: Record<string, string>;
}

function identifier(name: string, chainId: number, upper: boolean) {
  const slug =
    name
      .replace(/[^a-zA-Z0-9]+(.)/g, (_, char) => char.toUpperCase())
      .replace(/[^a-zA-Z0-9]/g, "")
      .replace(/^(\d)/, "_$1") || "chain";
  const first = slug.charAt(0);
  const initial = upper ? first.toUpperCase() : first.toLowerCase();
  return initial + slug.slice(1) + chainId;
}

function screamingSnakeCase(name: string): string {
  return name
    .replace(/([A-Z])/g, "_$1")
    .replace(/^_/, "")
    .toUpperCase();
}

function namesFor(name: string, chainId: number): Names {
  const ts = identifier(name, chainId, false);
  const go = identifier(name, chainId, true);
  const zig =
    name
      .replace(/[^a-zA-Z0-9_]/g, "_")
      .replace(/^(\d)/, "_$1")
      .replace(/_+/g, "_") + `_${chainId}`;
  return {
    ts: { record: ts, id: "CHAIN_ID_" + screamingSnakeCase(ts) },
    go: {
      record: go.startsWith("_") ? "Chain" + go.slice(1) : go,
      id: "ChainID" + screamingSnakeCase(go),
    },
    zig: { record: zig, id: "CHAIN_ID_" + zig.toUpperCase() },
  };
}

// Consult the previous declarations only on the first occurrence of a
// collision. Persist that decision in compatibility.json so clean generation
// and --check need only the snapshots. Aliases point directly at primaries.
function previousOwners(root: string, language: Language) {
  const owners = new Map<string, string>();
  const path = join(root, "src", "chains." + language);
  if (!existsSync(path)) return owners;
  let record: string | undefined;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const id =
      /^(?:export const |pub const |\t)(\w+)(?:: u64|\s+uint64)? = (\d+);?$/.exec(
        line,
      );
    if (id?.[1]) owners.set(id[1], "id_" + id[2]);
    const start =
      /^(?:export const |pub const |var )(\w+)(?:: Chain)? = (?:Chain)?\{$/.exec(
        line,
      );
    if (start) record = start[1];
    const field = /^\s+(?:"chainId":|\.chain_id =|ChainID:)\s+(\d+),?$/.exec(
      line,
    );
    if (record && field) {
      owners.set(record, "record_" + field[1]);
      record = undefined;
    }
    const alias =
      /^(?:export const |pub const |var |const )(\w+) = (\w+);?$/.exec(line);
    if (alias?.[1] && alias[2]) {
      const owner = owners.get(alias[2]);
      if (owner) owners.set(alias[1], owner);
    }
  }
  return owners;
}

export function planSymbols(
  root: string,
  byId: Map<number, ChainData>,
  history: History,
) {
  const primary = new Map<ChainData, Names>();
  const aliases: { chain: ChainData; names: Names }[] = [];
  const claims = new Map<
    string,
    { lang: Language; symbol: string; group: Map<string, Pair[]> }
  >();
  function register(chain: ChainData, name: string) {
    const names = namesFor(name, chain.chainId);
    for (const lang of ["ts", "go", "zig"] as const) {
      for (const kind of ["record", "id"] as const) {
        const symbol = names[lang][kind];
        const key = lang + ":" + symbol;
        const owner = kind + "_" + chain.chainId;
        const group = claims.get(key)?.group ?? new Map<string, Pair[]>();
        const uses = group.get(owner) ?? [];
        uses.push(names[lang]);
        group.set(owner, uses);
        claims.set(key, { lang, symbol, group });
      }
    }
    return names;
  }

  for (const chain of byId.values())
    primary.set(chain, register(chain, chain.shortName || chain.name));
  for (const [id, names] of Object.entries(history.shortNames)) {
    const chain = byId.get(Number(id));
    if (!chain) throw new Error(`Missing chain ${id} for compatibility alias`);
    for (const old of Array.isArray(names) ? names : [names])
      aliases.push({ chain, names: register(chain, old || chain.name) });
  }

  const owners = { ...history.symbolOwners };
  const idOf = (owner: string) => Number(owner.split("_")[1]);
  const previous = new Map<Language, Map<string, string>>();
  let changed = false;
  for (const [key, { lang, symbol, group }] of claims) {
    let incumbent = owners[key];
    if (group.size === 1 && !incumbent) continue;
    if (!incumbent) {
      const known = previous.get(lang) ?? previousOwners(root, lang);
      previous.set(lang, known);
      incumbent =
        known.get(symbol) ??
        [...group.keys()].sort((a, b) => idOf(a) - idOf(b))[0]!;
      owners[key] = incumbent;
      changed = true;
    }
    if (!group.has(incumbent))
      throw new Error(`Missing published owner of ${key}, check shortNames`);
    for (const [owner, pairs] of group) {
      if (owner === incumbent) continue;
      const kind = owner.startsWith("id_") ? "id" : "record";
      // All natural names end in digits. This suffix cannot be generated by
      // sanitization, even for names containing digits or underscores.
      for (const pair of pairs) pair[kind] += "__" + owner + "_compat";
    }
  }

  function symbols(language: Language) {
    const emitted = new Set<string>();
    for (const names of primary.values()) {
      const pair = names[language];
      emitted.add(pair.record);
      emitted.add(pair.id);
    }
    function unique(name: string) {
      if (emitted.has(name)) return undefined;
      emitted.add(name);
      return name;
    }
    return {
      get: (chain: ChainData) => primary.get(chain)![language],
      aliases: aliases.map(({ chain, names }) => ({
        target: primary.get(chain)![language],
        id: unique(names[language].id),
        record: unique(names[language].record),
      })),
    };
  }
  return { symbols, owners: changed ? owners : undefined };
}

export type Symbols = ReturnType<ReturnType<typeof planSymbols>["symbols"]>;
