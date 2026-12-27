/-
  ChainsFormal.Audit: build-time proof audit.

  `#audit_chains_formal` walks every theorem declared under the `ChainsFormal`
  namespace and fails elaboration (and therefore `lake build`) if any of them
  depends on an axiom outside Lean's three standard axioms. `sorryAx` is not in
  that set, so an admitted proof anywhere in the library fails the build even if
  warnings were not already errors. The command also requires the headline
  theorems to exist under their documented names, so a rename or deletion fails
  the build instead of silently shrinking the proved surface.
-/
import Lean
import ChainsFormal.Registry
import ChainsFormal.Lookup
import ChainsFormal.BinarySearch
import ChainsFormal.TemplateRpc
import ChainsFormal.Merge
import ChainsFormal.Alias
import ChainsFormal.TsGuard
import ChainsFormal.Parity
import ChainsFormal.Witness

open Lean Elab Command

namespace ChainsFormal.Audit

/-- Axioms a `ChainsFormal` theorem may depend on. -/
def allowedAxioms : List Name := [``propext, ``Classical.choice, ``Quot.sound]

/-- Headline theorems that must exist. Double-backtick names are resolved at
    elaboration time, so a missing theorem is a compile error. -/
def requiredTheorems : List Name := [
  ``ChainsFormal.strictlySorted_unique_ids,
  ``ChainsFormal.strictlySorted_toArray,
  ``ChainsFormal.lookupLinear_bijection,
  ``ChainsFormal.getChainByIdSafe_eq_lookupLinear,
  ``ChainsFormal.binarySearch_sound,
  ``ChainsFormal.binarySearch_complete,
  ``ChainsFormal.binarySearch_eq_lookupLinear,
  ``ChainsFormal.midpoint_no_overflow,
  ``ChainsFormal.binarySearch_probes_le,
  ``ChainsFormal.isSafeRpc_false_of_brace,
  ``ChainsFormal.isSafeRpc_false_of_template,
  ``ChainsFormal.stripTemplateRpcs_sound,
  ``ChainsFormal.stripTemplateRpcs_complete,
  ``ChainsFormal.stripTemplateRpcs_eq_self_iff,
  ``ChainsFormal.stripTemplateRpcs_idempotent,
  ``ChainsFormal.httpRpcs_stripTemplateRpcs_sound,
  ``ChainsFormal.mergeOverlay_preserves_sorted,
  ``ChainsFormal.mem_mergeOverlay_of_overlay,
  ``ChainsFormal.mem_mergeOverlay_inv,
  ``ChainsFormal.resolveAlias_preserves_canonical,
  ``ChainsFormal.tsGetChainById_sound,
  ``ChainsFormal.ts_eq_binarySearch,
  ``ChainsFormal.buildRegistry_unique_ids,
  ``ChainsFormal.registry_cross_language_parity,
  ``ChainsFormal.registry_chainlist_lookup,
  ``ChainsFormal.Witness.demo_hit,
  ``ChainsFormal.Witness.demo_miss,
  ``ChainsFormal.Witness.demo_overlay_wins
]

elab "#audit_chains_formal" : command => do
  let env ← getEnv
  let theorems : Array Name := env.constants.fold (init := #[]) fun acc name info =>
    match info with
    | .thmInfo _ =>
      if (`ChainsFormal).isPrefixOf name && !name.isInternal then acc.push name else acc
    | _ => acc
  for name in requiredTheorems do
    unless theorems.contains name do
      throwError "ChainsFormal audit: required theorem {name} is missing"
  let mut usedAxioms : Array Name := #[]
  for name in theorems do
    let axioms ← collectAxioms name
    for ax in axioms do
      unless allowedAxioms.contains ax do
        throwError "ChainsFormal audit: {name} depends on non-standard axiom {ax}"
      unless usedAxioms.contains ax do
        usedAxioms := usedAxioms.push ax
  logInfo m!"ChainsFormal audit: {theorems.size} theorem constants checked (declared theorems plus compiler-generated equation lemmas), {requiredTheorems.length} required theorems present, 0 sorryAx dependencies, axioms used: {usedAxioms.toList}"

#audit_chains_formal

end ChainsFormal.Audit
