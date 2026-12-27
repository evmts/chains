/-
  ChainsFormal.Alias: backwards-compatibility aliases from `data/compatibility.json`
  (`shortNames`), emitted by scripts/generate.ts as constants that point at the
  canonical record for the same chain ID.
-/
import ChainsFormal.BinarySearch

namespace ChainsFormal

/-- Compatibility alias descriptor mapping a deprecated `shortName` to a canonical `chainId`. -/
structure CompatAlias where
  oldShortName : String
  targetChainId : Nat
  deriving DecidableEq, Repr

/-- Alias resolution resolves via the canonical binary search and always agrees with
    direct canonical lookup. -/
def resolveAlias (arr : Array ChainRecord) (a : CompatAlias) : Option ChainRecord :=
  binarySearch arr a.targetChainId

theorem resolveAlias_preserves_canonical
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    (a : CompatAlias) {k : Nat} (hk : k < arr.size)
    (htarget : arr[k].chainId = a.targetChainId) :
    resolveAlias arr a = some arr[k] ∧ resolveAlias arr a = lookupLinear arr a.targetChainId := by
  unfold resolveAlias
  constructor
  · rw [← htarget]
    exact binarySearch_complete arr hsorted hk
  · exact binarySearch_eq_lookupLinear arr hsorted a.targetChainId

/-- Aliases may be renamed independently without changing their target. -/
theorem resolveAlias_same_target (arr : Array ChainRecord) (a b : CompatAlias)
    (h : a.targetChainId = b.targetChainId) : resolveAlias arr a = resolveAlias arr b := by
  unfold resolveAlias
  rw [h]

/-- An orphaned alias never resolves to the closest neighboring ID. -/
theorem resolveAlias_absent (arr : Array ChainRecord) (a : CompatAlias)
    (missing : ∀ i : Nat, (hi : i < arr.size) → arr[i].chainId ≠ a.targetChainId) :
    resolveAlias arr a = none :=
  binarySearch_none_of_absent arr a.targetChainId missing

/-- Two aliases for distinct IDs cannot return the same concrete record,
    even if the registry has not been validated. -/
theorem resolveAlias_distinct (arr : Array ChainRecord) (a b : CompatAlias) (c : ChainRecord)
    (ha : resolveAlias arr a = some c) (hb : resolveAlias arr b = some c) :
    a.targetChainId = b.targetChainId := by
  obtain ⟨_, _, _, hid⟩ := binarySearch_sound arr a.targetChainId ha
  obtain ⟨_, _, _, hid'⟩ := binarySearch_sound arr b.targetChainId hb
  exact hid.symm.trans hid'

end ChainsFormal
