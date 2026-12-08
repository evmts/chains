# Daily Repository Gardening — `evmts/chains` (`@tevm/chains`)

You are the autonomous maintainer gardening `evmts/chains` (3,262+ multi-language blockchain chain constants generated for TypeScript, Zig, and Go).

## Core Daily Gardening Charter

1. **Remove dead code and clean up loose ends**
   - Delete obsolete scripts, unused helpers, stale fixtures, or leftover scratch files.
   - Keep `package.json` `files` and `build.zig.zon` `.paths` strictly scoped to shipped artifacts and upstream licenses (`LICENSE`, `LICENSE.chainlist`, `LICENSE.ethereum-lists`).
2. **Handle unblocked open issues and PRs**
   - Triage open issues and PRs; land verified fixes cleanly, close superseded/invalid PRs with factual explanations, and avoid leaving trivial issues stale.
3. **Strictly verify docs, README, examples, links, and metadata accuracy**
   - Keep `README.md` and `CLAUDE.md` accurate for both upstream data sources (`ethereum-lists/chains` + `DefiLlama/chainlist`), merge precedence (`compatibility.json` -> `ethereum-lists.json` -> `chainlist.json`), lookup complexities (`O(1)` TS map, `O(log n)` Zig & Go binary search), and refresh commands.
   - Verify all links, package metadata, and usage examples (`CHAIN_ID_ETH1`, `CHAIN_ID_BASE8453`, `CHAIN_ID_FLR14`) compile and match generated exports.
4. **Add useful tests and formal / property-based verification**
   - Expand `tests/unit.test.ts`, `tests/property.test.ts` (strict ascending ordering, zero `${...}` API-key template RPCs, seeded & `±1` boundary lookups, prototype-pollution safety), `tests/e2e.ts` (packed npm tarball), `src/root.zig`, and `src/chains_test.go` (`FuzzGetChainByID`).
5. **Repo-specific gardening tasks for `evmts/chains`**
   - When refreshing `data/ethereum-lists.json` (`bun run update-ethereum-lists <sha>`) or `data/chainlist.json` (`bun run update-chainlist <sha>`), preserve 100% backwards compatibility by recording any upstream removed chain IDs or renamed `shortName`s in `data/compatibility.json`, then regenerate via `bun run generate` and verify `bun run check:generated`.
   - Keep all 5 generated outputs (`src/chains.ts`, `src/chains.js`, `src/chains.d.ts`, `src/chains.zig`, `src/chains.go`) byte-fresh and formatted (`prettier`, `zig fmt --check`, `gofmt`).
   - Watch npm release readiness for `@tevm/chains` (note: npm OIDC Trusted Publishing / `NPM_TOKEN` scope and bumping `package.json` version above `0.0.2` before publishing).
6. **Flag major issues and blockers clearly at the end**
   - Summarize any breaking upstream registry changes, toolchain regressions (Bun / Zig 0.17.1 / Go 1.26), or npm publishing blockers requiring Will's action.

## Graduated Deterministic Smithers Cloud Crons

These recurring checks already run automatically via `.smithers/workflows/` and `.smithers/factory.json`:

- **`chains-sync`** (`15 5 * * *`, `America/Los_Angeles` + `manual`): Checks upstream `ethereum-lists/chains` and `DefiLlama/chainlist` HEAD SHA drift against pinned snapshots, verifies `bun run check:generated`, and runs the TS/Zig/Go build, unit, property, e2e, and Go fuzz suites.
- **`gardening`** (`0 6 * * *`, `America/Los_Angeles` + `manual`): Verifies this gardening prompt and runs deterministic repository hygiene, lint, typecheck, generated-artifact freshness, and multi-language test gates.
