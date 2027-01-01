// Text -> ranked chains over a columnar index. Shared by variants B and C so a
// difference between them can only come from the data format.

export const TESTNET = 1;
export const DEPRECATED = 2;
export const RED_FLAG = 4;

const TEST_WORDS = /\b(testnet|test|devnet|sepolia|goerli|holesky|hoodi)\b/;

export function normalize(text) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Optimal string alignment distance, abandoned once it must exceed `max`.
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (same ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        cost = Math.min(cost, before[j - 2] + 1);
      row[j] = cost;
      if (cost < best) best = cost;
    }
    if (best > max) return max + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length];
}

// Short words get no typo budget: one edit turns too many of them into another.
const budget = (word) => (word.length < 4 ? 0 : word.length < 9 ? 1 : 2);

export function createResolver({ ids, names, shorts, symbols, flags, rpcs }) {
  const rows = ids.map((_, i) => {
    const name = normalize(names[i]);
    return {
      name,
      core: name.replace(/ (mainnet|network|chain)$/, ""),
      words: name.split(" "),
      short: normalize(shorts[i]),
      symbol: normalize(symbols[i]),
    };
  });

  function score(row, query, words, max) {
    if (row.name === query) return 100;
    if (row.core === query) return 96;
    if (row.short === query) return 94;
    if (row.symbol === query) return 80;
    let exact = 0;
    let prefix = 0;
    for (const word of words) {
      if (row.words.includes(word)) exact++;
      else if (word.length > 1 && row.words.some((w) => w.startsWith(word)))
        prefix++;
    }
    if (exact + prefix === words.length)
      return (row.words[0].startsWith(words[0]) ? 78 : 66) - prefix * 2;
    if (max === 0) return 0;
    const whole = Math.min(
      distance(query, row.name, max),
      distance(query, row.core, max),
    );
    if (whole <= max) return 62 - whole * 4;
    let edits = 0;
    for (const word of words) {
      const allowed = budget(word);
      let best = allowed + 1;
      for (const candidate of row.words) {
        best = Math.min(best, distance(word, candidate, allowed));
        if (best === 0) break;
      }
      if (best > allowed) return 0;
      edits += best;
    }
    return 48 - edits * 4;
  }

  // Returns matches best first. `ambiguous` is true when the runner-up matched
  // the text equally well, so only the tie-breakers separate them.
  return function find(text, { limit = 5 } = {}) {
    const query = normalize(String(text));
    if (!query) return { matches: [], ambiguous: false };
    if (/^\d+$/.test(query)) {
      const at = ids.indexOf(Number(query));
      return { matches: at < 0 ? [] : [ids[at]], ambiguous: false };
    }
    const words = query.split(" ");
    const wantsTest = TEST_WORDS.test(query);
    const max = budget(query);
    const hits = [];
    for (let i = 0; i < rows.length; i++) {
      const text = score(rows[i], query, words, max);
      if (text === 0) continue;
      let rank = text;
      if (!wantsTest && flags[i] & TESTNET) rank -= 15;
      if (flags[i] & DEPRECATED) rank -= 10;
      if (flags[i] & RED_FLAG) rank -= 10;
      hits.push({ i, rank });
    }
    // Listed endpoint count is the only popularity signal in the registry.
    hits.sort(
      (a, b) => b.rank - a.rank || rpcs[b.i] - rpcs[a.i] || ids[a.i] - ids[b.i],
    );
    return {
      matches: hits.slice(0, limit).map((hit) => ids[hit.i]),
      ambiguous: hits.length > 1 && hits[0].rank === hits[1].rank,
    };
  };
}
