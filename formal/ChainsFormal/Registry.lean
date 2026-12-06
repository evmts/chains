/-
  ChainsFormal.Registry: the registry model shared by every other module.

  `ChainRecord` abstracts one generated chain constant. `StrictlySorted` is the
  invariant `parseSnapshot` (scripts/chainlist.ts) and the generator's
  `sort((left, right) => left.chainId - right.chainId)` (scripts/generate.ts)
  establish for `allChains` / `all_chains` / `AllChains`.

  The list predicate `ListStrictlySorted` is the adjacent-pair form. It is the
  exact shape the SMT suite discharges on the concrete generated ID table
  (`registry_ids_strictly_increasing`), and `strictlySorted_toArray` lifts it to
  the pairwise array form every lookup theorem consumes.
-/

namespace ChainsFormal

/-- Core chain metadata modeled for registry & lookup verification. -/
structure ChainRecord where
  chainId : Nat
  shortName : String
  rpcs : List String
  deriving DecidableEq, Repr

/-- Strictly increasing chain IDs across the ordered registry array. -/
def StrictlySorted (arr : Array ChainRecord) : Prop :=
  ∀ i j : Nat, i < j → (hi : i < arr.size) → (hj : j < arr.size) →
    arr[i].chainId < arr[j].chainId

/-- All registry chain IDs are strictly positive (matching `validateChain`). -/
def AllPositive (arr : Array ChainRecord) : Prop :=
  ∀ i : Nat, (hi : i < arr.size) → 0 < arr[i].chainId

/-! ## 1. Chain-ID Uniqueness -/

/-- Strict monotonicity guarantees no two distinct indices share a chain ID. -/
theorem strictlySorted_unique_ids
    (arr : Array ChainRecord) (hsorted : StrictlySorted arr)
    {i j : Nat} (hi : i < arr.size) (hj : j < arr.size)
    (heq : arr[i].chainId = arr[j].chainId) : i = j := by
  by_cases hlt : i < j
  · have h := hsorted i j hlt hi hj
    omega
  · by_cases hgt : j < i
    · have h := hsorted j i hgt hj hi
      omega
    · omega

/-- If every chain has a positive ID, chain ID 0 never occurs in the registry. -/
theorem allPositive_excludes_zero
    (arr : Array ChainRecord) (hpos : AllPositive arr)
    (i : Nat) (hi : i < arr.size) : arr[i].chainId ≠ 0 := by
  have h := hpos i hi
  omega

/-! ## Adjacent-pair ordering on lists and its lift to arrays -/

/-- Strict chain-ID ordering predicate on lists. -/
def ListStrictlySorted : List ChainRecord → Prop
  | [] => True
  | [_] => True
  | x :: y :: rest => x.chainId < y.chainId ∧ ListStrictlySorted (y :: rest)

theorem ListStrictlySorted.tail {x : ChainRecord} {xs : List ChainRecord}
    (h : ListStrictlySorted (x :: xs)) : ListStrictlySorted xs := by
  cases xs with
  | nil => trivial
  | cons y ys => exact h.2

/-- In an adjacent-sorted list the head is strictly below every later element. -/
theorem listStrictlySorted_head_lt (x : ChainRecord) (xs : List ChainRecord)
    (h : ListStrictlySorted (x :: xs)) : ∀ y ∈ xs, x.chainId < y.chainId := by
  induction xs generalizing x with
  | nil =>
    intro y hy
    cases hy
  | cons z zs ih =>
    intro y hy
    have hxz : x.chainId < z.chainId := h.1
    rcases List.mem_cons.mp hy with hyz | hmem
    · rw [hyz]
      exact hxz
    · have hzy := ih z h.2 y hmem
      omega

/-- Adjacent ordering implies ordering between any two indices `i < j`. -/
theorem listStrictlySorted_get_lt (l : List ChainRecord) (h : ListStrictlySorted l)
    (i j : Nat) (hij : i < j) (hj : j < l.length) :
    (l[i]'(by omega)).chainId < (l[j]'hj).chainId := by
  induction l generalizing i j with
  | nil => exact absurd hj (by simp)
  | cons x xs ih =>
    cases j with
    | zero => omega
    | succ j' =>
      have hj' : j' < xs.length := by
        have hlen := hj
        simp only [List.length_cons] at hlen
        omega
      cases i with
      | zero =>
        simp only [List.getElem_cons_zero, List.getElem_cons_succ]
        exact listStrictlySorted_head_lt x xs h _ (List.getElem_mem hj')
      | succ i' =>
        simp only [List.getElem_cons_succ]
        exact ih h.tail i' j' (by omega) hj'

/-- The adjacent-pair list invariant yields the pairwise array invariant. -/
theorem strictlySorted_toArray (l : List ChainRecord) (h : ListStrictlySorted l) :
    StrictlySorted l.toArray := by
  intro i j hij hi hj
  have hj' : j < l.length := by simpa using hj
  simpa using listStrictlySorted_get_lt l h i j hij hj'

/-- Executable adjacent-pair check used by the differential oracle. -/
def strictlySortedB : List ChainRecord → Bool
  | [] => true
  | [_] => true
  | x :: y :: rest => decide (x.chainId < y.chainId) && strictlySortedB (y :: rest)

/-- The executable check decides exactly `ListStrictlySorted`. -/
theorem strictlySortedB_iff (l : List ChainRecord) :
    strictlySortedB l = true ↔ ListStrictlySorted l := by
  induction l with
  | nil => exact ⟨fun _ => trivial, fun _ => rfl⟩
  | cons x xs ih =>
    cases xs with
    | nil => exact ⟨fun _ => trivial, fun _ => rfl⟩
    | cons y ys =>
      show (decide (x.chainId < y.chainId) && strictlySortedB (y :: ys)) = true ↔
        x.chainId < y.chainId ∧ ListStrictlySorted (y :: ys)
      rw [Bool.and_eq_true, decide_eq_true_iff, ih]

/-- Every list element satisfies `p` exactly when every array index does. -/
theorem forall_getElem_toArray (l : List ChainRecord) (p : ChainRecord → Prop)
    (h : ∀ c ∈ l, p c) (i : Nat) (hi : i < l.toArray.size) : p l.toArray[i] := by
  have hi' : i < l.length := by simpa using hi
  have hmem : l[i] ∈ l := List.getElem_mem hi'
  simpa using h _ hmem

end ChainsFormal
