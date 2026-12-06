/-
  ChainsFormal.TsGuard: the TypeScript entry point emitted by scripts/generate.ts:

      export function getChainById(chainId: number): Chain | undefined {
        if (!Number.isSafeInteger(chainId) || chainId <= 0) return undefined;
        return chainById[chainId];
      }

  A JavaScript `number` argument is modeled as either an integer value or a
  non-integer (`NaN`, `±Infinity`, fractions). `Number.isSafeInteger` accepts
  exactly the integers with magnitude at most `2^53 - 1 = 9007199254740991`.
-/
import ChainsFormal.Lookup

namespace ChainsFormal

/-- A JavaScript `number` as seen by `Number.isSafeInteger`. -/
inductive TsNumber where
  | int (value : Int)
  | nonInteger
  deriving DecidableEq, Repr

/-- `Number.isSafeInteger(chainId) && chainId > 0` on an integer-valued number. -/
def tsGuardInt (z : Int) : Bool :=
  decide (0 < z ∧ z ≤ 9007199254740991)

/-- TypeScript `getChainById`: guard, then the `chainById` index. -/
def tsGetChainById (arr : Array ChainRecord) : TsNumber → Option ChainRecord
  | .nonInteger => none
  | .int z => if tsGuardInt z then lookupLinear arr z.toNat else none

/-- Every registry chain ID is a JavaScript safe integer (`assertUint` in scripts/chainlist.ts). -/
def AllSafe (arr : Array ChainRecord) : Prop :=
  ∀ i : Nat, (hi : i < arr.size) → arr[i].chainId ≤ 9007199254740991

/-- `NaN`, infinities and fractions never resolve to a chain. -/
theorem tsGetChainById_nonInteger (arr : Array ChainRecord) :
    tsGetChainById arr .nonInteger = none := rfl

/-- Zero and negative integers never resolve to a chain. -/
theorem tsGetChainById_nonPositive (arr : Array ChainRecord) (z : Int) (hz : z ≤ 0) :
    tsGetChainById arr (.int z) = none := by
  have hguard : tsGuardInt z = false := by
    unfold tsGuardInt
    exact decide_eq_false (by omega)
  simp [tsGetChainById, hguard]

/-- Integers above `Number.MAX_SAFE_INTEGER` never resolve to a chain. -/
theorem tsGetChainById_unsafe (arr : Array ChainRecord) (z : Int)
    (hz : 9007199254740991 < z) : tsGetChainById arr (.int z) = none := by
  have hguard : tsGuardInt z = false := by
    unfold tsGuardInt
    exact decide_eq_false (by omega)
  simp [tsGetChainById, hguard]

/-- Inside the guard the function is exactly the `chainById` index. -/
theorem tsGetChainById_safe (arr : Array ChainRecord) (t : Nat)
    (hpos : 0 < t) (hsafe : t ≤ 9007199254740991) :
    tsGetChainById arr (.int (t : Int)) = lookupLinear arr t := by
  have hguard : tsGuardInt (t : Int) = true := by
    unfold tsGuardInt
    exact decide_eq_true (by omega)
  have htoNat : (t : Int).toNat = t := by simp
  show (if tsGuardInt (t : Int) = true then lookupLinear arr (t : Int).toNat else none) =
    lookupLinear arr t
  split
  · rw [htoNat]
  · rename_i hnot
    exact absurd hguard hnot

/-- Soundness of the TypeScript entry point: a returned chain is a registry record
    whose `chainId` equals the argument, and the argument is a positive safe integer. -/
theorem tsGetChainById_sound (arr : Array ChainRecord) (z : Int) {c : ChainRecord}
    (hres : tsGetChainById arr (.int z) = some c) :
    0 < z ∧ z ≤ 9007199254740991 ∧
      ∃ i : Nat, ∃ hi : i < arr.size, arr[i] = c ∧ c.chainId = z.toNat := by
  have hres' : (if tsGuardInt z = true then lookupLinear arr z.toNat else none) = some c := hres
  split at hres'
  · rename_i hguard
    have hrange : 0 < z ∧ z ≤ 9007199254740991 := by
      unfold tsGuardInt at hguard
      exact of_decide_eq_true hguard
    have ⟨i, hi, hrec, hid⟩ := lookupLinear_sound arr z.toNat hres'
    exact ⟨hrange.1, hrange.2, i, hi, hrec, hid⟩
  · contradiction

end ChainsFormal
