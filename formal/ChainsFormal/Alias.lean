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

end ChainsFormal
