/-
  ChainsFormal.Lookup: reference lookup semantics.

  `lookupLinear` is the specification of the TypeScript `chainById[id]` index and
  the Go `ChainByID[id]` map: the unique record whose `chainId` equals the key.
-/
import ChainsFormal.Registry

namespace ChainsFormal

/-! ## 2. Reference Lookup & Bijection (TS `chainById` / `getChainById`) -/

/-- Reference linear scan from index `idx` upward. -/
def lookupLinearFrom (arr : Array ChainRecord) (target : Nat) (idx : Nat) :
    Option ChainRecord :=
  if h : idx < arr.size then
    if arr[idx].chainId == target then
      some arr[idx]
    else
      lookupLinearFrom arr target (idx + 1)
  else
    none
termination_by arr.size - idx

/-- Reference linear lookup across the full registry (exact specification of `chainById[id]`). -/
def lookupLinear (arr : Array ChainRecord) (target : Nat) : Option ChainRecord :=
  lookupLinearFrom arr target 0

/-- TypeScript `getChainById` safe positive-integer guard over `chainById`. -/
def getChainByIdSafe (arr : Array ChainRecord) (target : Nat) : Option ChainRecord :=
  if target == 0 then none else lookupLinear arr target

theorem lookupLinearFrom_sound
    (arr : Array ChainRecord) (target idx : Nat) {c : ChainRecord}
    (hres : lookupLinearFrom arr target idx = some c) :
    ∃ i : Nat, ∃ hi : i < arr.size, idx ≤ i ∧ arr[i] = c ∧ c.chainId = target := by
  unfold lookupLinearFrom at hres
  split at hres
  · rename_i hlt
    split at hres
    · rename_i heq
      injection hres with hc
      have hid : arr[idx].chainId = target := by simpa using heq
      exact ⟨idx, hlt, Nat.le_refl idx, hc, by rw [← hc]; exact hid⟩
    · have ⟨i, hi, hge, hrec, hid⟩ := lookupLinearFrom_sound arr target (idx + 1) hres
      exact ⟨i, hi, by omega, hrec, hid⟩
  · contradiction
termination_by arr.size - idx

theorem lookupLinearFrom_none
    (arr : Array ChainRecord) (target idx : Nat)
    (hnone : ∀ i : Nat, (hi : i < arr.size) → idx ≤ i → arr[i].chainId ≠ target) :
    lookupLinearFrom arr target idx = none := by
  unfold lookupLinearFrom
  split
  · rename_i hlt
    have hne : arr[idx].chainId ≠ target := hnone idx hlt (Nat.le_refl idx)
    have hbeq : (arr[idx].chainId == target) = false := beq_false_of_ne hne
    simp only [hbeq, Bool.false_eq_true, ↓reduceIte]
    exact lookupLinearFrom_none arr target (idx + 1) (fun i hi hge => hnone i hi (by omega))
  · rfl
termination_by arr.size - idx

theorem lookupLinearFrom_complete
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    {k : Nat} (hk : k < arr.size) (idx : Nat) (hle : idx ≤ k) :
    lookupLinearFrom arr arr[k].chainId idx = some arr[k] := by
  unfold lookupLinearFrom
  have hidx : idx < arr.size := by omega
  simp only [hidx, ↓reduceDIte]
  by_cases heq : idx = k
  · subst heq
    simp
  · have hlt : idx < k := by omega
    have hcid : arr[idx].chainId < arr[k].chainId := hsorted idx k hlt hidx hk
    have hne : arr[idx].chainId ≠ arr[k].chainId := by omega
    have hbeq : (arr[idx].chainId == arr[k].chainId) = false := beq_false_of_ne hne
    simp only [hbeq, Bool.false_eq_true, ↓reduceIte]
    exact lookupLinearFrom_complete arr hsorted hk (idx + 1) (by omega)
termination_by arr.size - idx

/-- Lookup soundness: any returned chain exists in `arr` with matching `chainId`. -/
theorem lookupLinear_sound
    (arr : Array ChainRecord) (target : Nat) {c : ChainRecord}
    (hres : lookupLinear arr target = some c) :
    ∃ i : Nat, ∃ hi : i < arr.size, arr[i] = c ∧ c.chainId = target := by
  have ⟨i, hi, _, hrec, hid⟩ := lookupLinearFrom_sound arr target 0 hres
  exact ⟨i, hi, hrec, hid⟩

/-- Lookup completeness: every element of a strictly sorted registry is found by its `chainId`. -/
theorem lookupLinear_complete
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    {k : Nat} (hk : k < arr.size) :
    lookupLinear arr arr[k].chainId = some arr[k] :=
  lookupLinearFrom_complete arr hsorted hk 0 (Nat.zero_le k)

/-- Lookup bijection: on a strictly sorted registry, lookup returns `some c` if and only if
    `c` is the unique record at some index `i` with `c.chainId = target`. -/
theorem lookupLinear_bijection
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    (target : Nat) (c : ChainRecord) :
    lookupLinear arr target = some c ↔
      ∃ i : Nat, ∃ hi : i < arr.size, arr[i] = c ∧ c.chainId = target := by
  constructor
  · exact lookupLinear_sound arr target
  · rintro ⟨i, hi, rfl, rfl⟩
    exact lookupLinear_complete arr hsorted hi

/-- Uniqueness of lookup target: if lookup returns `some c₁` and `c₂` at index `j` has the same
    chain ID in a strictly sorted registry, then `c₁ = c₂`. -/
theorem lookupLinear_unique_entry
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    {c : ChainRecord} {j : Nat} (hj : j < arr.size)
    (hres : lookupLinear arr arr[j].chainId = some c) :
    c = arr[j] := by
  have hcomp := lookupLinear_complete arr hsorted hj
  rw [hcomp] at hres
  injection hres with h
  exact h.symm

/-- TypeScript safe guard `getChainByIdSafe` rejects 0 and agrees everywhere with `lookupLinear`
    when all chain IDs are positive. -/
theorem getChainByIdSafe_zero (arr : Array ChainRecord) :
    getChainByIdSafe arr 0 = none := by
  simp [getChainByIdSafe]

theorem getChainByIdSafe_eq_lookupLinear
    (arr : Array ChainRecord) (hpos : AllPositive arr) (target : Nat) :
    getChainByIdSafe arr target = lookupLinear arr target := by
  unfold getChainByIdSafe
  by_cases hz : target = 0
  · subst hz
    simp only [beq_self_eq_true, ↓reduceIte]
    symm
    exact lookupLinearFrom_none arr 0 0 (fun i hi _ => allPositive_excludes_zero arr hpos i hi)
  · have hbeq : (target == 0) = false := beq_false_of_ne hz
    simp [hbeq]

end ChainsFormal
