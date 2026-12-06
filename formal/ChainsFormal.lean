/-
  ChainsFormal: formal specification and proofs for @tevm/chains
  (TypeScript, Zig, and Go chain registry and lookup invariants).

  Modules:
  - `Registry`     registry model, chain-ID uniqueness, adjacent-to-pairwise ordering lift
  - `Lookup`       reference index semantics (`chainById` / `ChainByID`)
  - `BinarySearch` Zig/Go half-open binary search: soundness, completeness, equivalence,
                   overflow-free midpoint, logarithmic probe bound
  - `TemplateRpc`  `${...}` template-RPC rejection and the HTTP(S) scheme filter
  - `Merge`        overlay merge ordering, precedence, and provenance
  - `Alias`        backwards-compatibility alias resolution
  - `TsGuard`      TypeScript safe-positive-integer guard
  - `Parity`       TypeScript = Zig = Go lookup parity and the end-to-end registry theorem
  - `Witness`      constructive non-vacuity witnesses
  - `Audit`        build-time axiom and required-theorem audit

  `ChainsOracle.lean` compiles the verified `buildRegistry` and `binarySearch`
  into the `chains_oracle` executable used by the differential fuzzer.
-/
import ChainsFormal.Registry
import ChainsFormal.Lookup
import ChainsFormal.BinarySearch
import ChainsFormal.TemplateRpc
import ChainsFormal.Merge
import ChainsFormal.Alias
import ChainsFormal.TsGuard
import ChainsFormal.Parity
import ChainsFormal.Witness
import ChainsFormal.Audit
