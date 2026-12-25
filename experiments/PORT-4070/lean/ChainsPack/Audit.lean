/- Fails the build if a theorem in `ChainsPack` needs a non-standard axiom. -/
import Lean
import ChainsPack.Verify

open Lean Elab Command

elab "#audit_chains_pack" : command => do
  let names := (← getEnv).constants.fold (init := #[]) fun acc name info =>
    if info matches .thmInfo _ && (`ChainsPack).isPrefixOf name && !name.isInternal
    then acc.push name else acc
  for name in [``ChainsPack.verify_sound, ``ChainsPack.verify_complete,
      ``ChainsPack.resolve_sound, ``ChainsPack.resolve_live,
      ``ChainsPack.verify_eq_binarySearch, ``ChainsPack.coversB_iff] do
    unless names.contains name do throwError "missing theorem {name}"
  for name in names do
    for ax in ← collectAxioms name do
      unless [``propext, ``Classical.choice, ``Quot.sound].contains ax do
        throwError "{name} depends on {ax}"
  logInfo m!"ChainsPack audit: {names.size} theorem constants, standard axioms only"

#audit_chains_pack
