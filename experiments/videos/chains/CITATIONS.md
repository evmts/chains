# Citations

Everything was read on 25 December 2026. `408e4c7` is `408e4c73736166d249c5f971f3c21719476d1209`, committed 2026-12-18T20:36:14Z.

| Figure                                                   | Source                                                                                           | Source date |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------- |
| 3,262 chains on main; layers of 2,941, 563 and 3         | `src/chains.ts`, `data/*.json` at `408e4c7`                                                      | 2026-12-18  |
| 163 chains in v0.0.1, without IDs 1, 143 or 8453         | `src/chains.ts` at tag `v0.0.1` (`d838add`), and the npm 0.0.1 tarball                           | 2025-11-02  |
| Commit times                                             | `https://proxy.golang.org/github.com/evmts/chains/@v/` + `v0.0.1.info`, `<sha>.info`             | as listed   |
| npm `latest` is 0.0.1; 1.1.0-next.57 on 21 May 2024      | `https://registry.npmjs.org/@tevm%2fchains`                                                      | 2025-11-02  |
| 1.1.0-next is a viem wrapper                             | `src/index.ts` in `https://registry.npmjs.org/@tevm/chains/-/chains-1.1.0-next.58.tgz`           | 2024-05-22  |
| Only tag is v0.0.1; `package.json` says 0.0.2            | `git ls-remote https://github.com/evmts/chains`; `package.json` at `408e4c7`                     | 2026-12-25  |
| viem 2.58.15: 715 IDs                                    | `chains/definitions/*.ts` in `https://registry.npmjs.org/viem/-/viem-2.58.15.tgz`                | 2026-12-21  |
| eth-chains 2.0.0: 849 IDs                                | `dist/src/chains.js` in `https://registry.npmjs.org/eth-chains/-/eth-chains-2.0.0.tgz`           | 2023-05-31  |
| evm-chains 0.2.0: 73 IDs                                 | `dist/cjs/chains.js` in `https://registry.npmjs.org/evm-chains/-/evm-chains-0.2.0.tgz`           | 2020-11-02  |
| @tevm/chains 0.0.1: 163 IDs                              | `src/chains.js` in `https://registry.npmjs.org/@tevm/chains/-/chains-0.0.1.tgz`                  | 2025-11-02  |
| Imported by 0 packages                                   | `https://pkg.go.dev/github.com/evmts/chains/src`                                                 | 2026-12-25  |
| Probe counts: mean 10.75, at most 12, chain 143 needs 11 | computed by `derive.py`; `bun bench/run.ts --smoke --json` gave the same mean, maximum and limit | 2026-12-25  |
| 6,533 lookups on 4 paths, 0 differences                  | `bun bench/run.ts --smoke --json` at `408e4c7`                                                   | 2026-12-25  |
| Tutorial output                                          | `demo/output-ts.txt` (Bun 1.4.5), `demo/output-go.txt` (Go 1.27.5)                               | 2026-12-25  |
| Code excerpts                                            | file and lines shown on screen, at `408e4c7`                                                     | 2026-12-18  |

Package counts are distinct chain IDs found by a text scan of the published files. The packages were not executed. Counts say nothing about use or quality, and these four are a selection rather than a full market survey.

## Unavailable

- npm downloads: `api.npmjs.org` was refused by the sandbox network.
- GitHub stars, forks, contributors and issues: `api.github.com` was refused.
- Named production users: the README names none, and no other primary source was found.
- Zig, Lean and Z3 results: those tools were not installed, so they were not run.
- Whether any RPC endpoint works: no endpoint was contacted.

`bun add github:evmts/chains`, the README's install command, was tried and failed with HTTP 400 from `api.github.com`. The tutorial installs the pinned source archive instead.
