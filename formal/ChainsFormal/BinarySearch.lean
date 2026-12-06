/-
  ChainsFormal.BinarySearch: the half-open `[low, high)` binary search emitted by
  scripts/generate.ts into `src/chains.zig` (`getChainById`) and `src/chains.go`
  (`GetChainByID`), with `mid = low + (high - low) / 2`.

  Proves soundness, completeness, equivalence with the reference lookup, the
  midpoint bounds that make the index arithmetic overflow-free at any machine
  width, and a logarithmic probe bound.
-/
import ChainsFormal.Lookup

namespace ChainsFormal

/-! ## 3. Sorted Binary-Search Soundness & Completeness (Go `GetChainByID` & Zig `getChainById`) -/

/-- Exact half-open `[low, high)` binary search matching `src/chains.go` and `src/chains.zig`:
    `mid = low + (high - low) / 2`. -/
def binarySearchAux (arr : Array ChainRecord) (target : Nat)
    (low high : Nat) (hbound : high ≤ arr.size) : Option ChainRecord :=
  if hlt : low < high then
    let mid := low + (high - low) / 2
    have hmid_lt : mid < arr.size := by omega
    let c := arr[mid]
    if c.chainId == target then
      some c
    else if c.chainId < target then
      binarySearchAux arr target (mid + 1) high hbound
    else
      binarySearchAux arr target low mid (by omega)
  else
    none
termination_by high - low

/-- Top-level binary search across `[0, arr.size)`. -/
def binarySearch (arr : Array ChainRecord) (target : Nat) : Option ChainRecord :=
  binarySearchAux arr target 0 arr.size (Nat.le_refl _)

/-- Binary search soundness: any result returned by `binarySearchAux` is a genuine element of `arr`
    within `[low, high)` whose `chainId` equals `target` (holds even without `StrictlySorted`). -/
theorem binarySearchAux_sound
    (arr : Array ChainRecord) (target low high : Nat) (hbound : high ≤ arr.size)
    {c : ChainRecord} (hres : binarySearchAux arr target low high hbound = some c) :
    ∃ i : Nat, ∃ hi : i < arr.size, low ≤ i ∧ i < high ∧ arr[i] = c ∧ c.chainId = target := by
  unfold binarySearchAux at hres
  split at hres
  · rename_i hlt
    dsimp only at hres
    split at hres
    · rename_i heq
      injection hres with hc
      have hmid_lt : low + (high - low) / 2 < arr.size := by omega
      have hid : arr[low + (high - low) / 2].chainId = target := by simpa using heq
      refine ⟨low + (high - low) / 2, hmid_lt, by omega, by omega, hc, ?_⟩
      rw [← hc]
      exact hid
    · split at hres
      · have ⟨i, hi, hlo, hhi, hrec, hid⟩ :=
          binarySearchAux_sound arr target (low + (high - low) / 2 + 1) high hbound hres
        exact ⟨i, hi, by omega, hhi, hrec, hid⟩
      · have ⟨i, hi, hlo, hhi, hrec, hid⟩ :=
          binarySearchAux_sound arr target low (low + (high - low) / 2) (by omega) hres
        exact ⟨i, hi, hlo, by omega, hrec, hid⟩
  · contradiction
termination_by high - low

theorem binarySearch_sound
    (arr : Array ChainRecord) (target : Nat) {c : ChainRecord}
    (hres : binarySearch arr target = some c) :
    ∃ i : Nat, ∃ hi : i < arr.size, arr[i] = c ∧ c.chainId = target := by
  have ⟨i, hi, _, _, hrec, hid⟩ := binarySearchAux_sound arr target 0 arr.size (Nat.le_refl _) hres
  exact ⟨i, hi, hrec, hid⟩

/-- Binary search completeness invariant: if `k ∈ [low, high)` in a strictly sorted array,
    `binarySearchAux` locates `arr[k]` by `arr[k].chainId`. -/
theorem binarySearchAux_complete
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    {k : Nat} (hk : k < arr.size)
    (low high : Nat) (hbound : high ≤ arr.size)
    (hlo : low ≤ k) (hhi : k < high) :
    binarySearchAux arr arr[k].chainId low high hbound = some arr[k] := by
  unfold binarySearchAux
  have hlt : low < high := by omega
  simp only [hlt, ↓reduceDIte]
  let mid := low + (high - low) / 2
  have hmid_lt : mid < arr.size := by omega
  by_cases heq : mid = k
  · simp [mid, heq]
  · by_cases hmid_k : mid < k
    · have hcid : arr[mid].chainId < arr[k].chainId := hsorted mid k hmid_k hmid_lt hk
      have hne : arr[mid].chainId ≠ arr[k].chainId := by omega
      have hbeq : (arr[mid].chainId == arr[k].chainId) = false := beq_false_of_ne hne
      simp only [mid] at hcid hbeq ⊢
      simp only [hbeq, Bool.false_eq_true, ↓reduceIte, hcid]
      exact binarySearchAux_complete arr hsorted hk (low + (high - low) / 2 + 1) high hbound (by omega) hhi
    · have hk_mid : k < mid := by omega
      have hcid : arr[k].chainId < arr[mid].chainId := hsorted k mid hk_mid hk hmid_lt
      have hne : arr[mid].chainId ≠ arr[k].chainId := by omega
      have hbeq : (arr[mid].chainId == arr[k].chainId) = false := beq_false_of_ne hne
      have hnotlt : ¬ (arr[mid].chainId < arr[k].chainId) := by omega
      simp only [mid] at hbeq hnotlt ⊢
      simp only [hbeq, Bool.false_eq_true, ↓reduceIte, hnotlt]
      exact binarySearchAux_complete arr hsorted hk low (low + (high - low) / 2) (by omega) hlo hk_mid
termination_by high - low

/-- Binary search completeness on the full array. -/
theorem binarySearch_complete
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    {k : Nat} (hk : k < arr.size) :
    binarySearch arr arr[k].chainId = some arr[k] :=
  binarySearchAux_complete arr hsorted hk 0 arr.size (Nat.le_refl _) (Nat.zero_le k) hk

/-- Binary search returns `none` whenever `target` does not occur in `arr`. -/
theorem binarySearch_none_of_absent
    (arr : Array ChainRecord) (target : Nat)
    (habsent : ∀ i : Nat, (hi : i < arr.size) → arr[i].chainId ≠ target) :
    binarySearch arr target = none := by
  cases h : binarySearch arr target with
  | none => rfl
  | some c =>
    have ⟨i, hi, hrec, hid⟩ := binarySearch_sound arr target h
    have hcontra := habsent i hi
    rw [hrec] at hcontra
    exact absurd hid hcontra

/-- Exact cross-language lookup parity theorem:
    On any strictly sorted registry, Go/Zig `binarySearch` produces the EXACT same result
    as TypeScript/Go `ChainByID` (`lookupLinear`) for EVERY `target : Nat`. -/
theorem binarySearch_eq_lookupLinear
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr) (target : Nat) :
    binarySearch arr target = lookupLinear arr target := by
  cases hlin : lookupLinear arr target with
  | some c =>
    have ⟨i, hi, hrec, hid⟩ := lookupLinear_sound arr target hlin
    subst hrec
    subst hid
    exact binarySearch_complete arr hsorted hi
  | none =>
    apply binarySearch_none_of_absent
    intro i hi hid
    have hcomp := lookupLinear_complete arr hsorted hi
    rw [hid] at hcomp
    rw [hlin] at hcomp
    contradiction

/-! ## Midpoint arithmetic and the logarithmic probe bound -/

/-- The midpoint stays inside the half-open window. -/
theorem midpoint_in_window (low high : Nat) (h : low < high) :
    low ≤ low + (high - low) / 2 ∧ low + (high - low) / 2 < high := by
  omega

/-- The midpoint never exceeds any bound on `high`: with `high ≤ 2^64 - 1` (Zig `usize`)
    or `high ≤ 2^63 - 1` (Go `int`) the expression `low + (high - low) / 2` cannot wrap. -/
theorem midpoint_no_overflow (low high bound : Nat) (h : low < high) (hb : high ≤ bound) :
    low + (high - low) / 2 < bound := by
  omega

/-- Both successor windows are at most half as wide as the current window. -/
theorem window_halves (low high : Nat) (h : low < high) :
    high - (low + (high - low) / 2 + 1) ≤ (high - low) / 2 ∧
      (low + (high - low) / 2) - low ≤ (high - low) / 2 := by
  omega

/-- Number of registry probes performed by `binarySearchAux` on the same inputs. -/
def binarySearchProbes (arr : Array ChainRecord) (target : Nat)
    (low high : Nat) (hbound : high ≤ arr.size) : Nat :=
  if hlt : low < high then
    let mid := low + (high - low) / 2
    have hmid_lt : mid < arr.size := by omega
    let c := arr[mid]
    if c.chainId == target then
      1
    else if c.chainId < target then
      1 + binarySearchProbes arr target (mid + 1) high hbound
    else
      1 + binarySearchProbes arr target low mid (by omega)
  else
    0
termination_by high - low

/-- A window narrower than `2^k` is resolved in at most `k` probes, for every target
    and every array (sorted or not). -/
theorem binarySearchProbes_le (arr : Array ChainRecord) (target : Nat) (k : Nat) :
    ∀ (low high : Nat) (hbound : high ≤ arr.size), high - low < 2 ^ k →
      binarySearchProbes arr target low high hbound ≤ k := by
  induction k with
  | zero =>
    intro low high hbound hw
    have hpow : 2 ^ 0 = 1 := Nat.pow_zero 2
    have hnlt : ¬ low < high := by omega
    unfold binarySearchProbes
    simp only [hnlt, ↓reduceDIte]
    omega
  | succ k ih =>
    intro low high hbound hw
    have hpow : 2 ^ (k + 1) = 2 ^ k * 2 := by rw [Nat.pow_succ]
    unfold binarySearchProbes
    split
    · rename_i hlt
      dsimp only
      split
      · omega
      · split
        · have hrec := ih (low + (high - low) / 2 + 1) high hbound (by omega)
          omega
        · have hrec := ih low (low + (high - low) / 2) (by omega) (by omega)
          omega
    · omega

/-- Lookup totality with an explicit cost: a registry of fewer than `2^k` chains
    answers every query in at most `k` probes. -/
theorem binarySearch_probes_le (arr : Array ChainRecord) (target k : Nat)
    (hsize : arr.size < 2 ^ k) :
    binarySearchProbes arr target 0 arr.size (Nat.le_refl _) ≤ k :=
  binarySearchProbes_le arr target k 0 arr.size (Nat.le_refl _) (by omega)

end ChainsFormal
