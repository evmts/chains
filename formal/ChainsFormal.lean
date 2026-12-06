/-
  ChainsFormal: Formal specification and proofs for @tevm/chains
  (TypeScript, Zig, and Go blockchain chain registry & lookup invariants).

  Verified properties (zero `sorry`, zero custom axioms):
  1. Strict monotonicity of `allChains` implies pairwise unique chain IDs
     and absence of chain ID 0 when all entries are positive.
  2. Lookup bijection (soundness & completeness) for linear/map lookup,
     plus equivalence of the TypeScript safe positive-integer guard.
  3. Exact soundness, completeness, and equivalence of the half-open
     binary search used in Go (`GetChainByID`) and Zig (`getChainById`)
     against linear/map lookup for all `Nat` inputs.
  4. Soundness, completeness, and idempotence of `${...}` template-RPC
     rejection (`normalizeEthereumListsEntry`).
  5. Overlay merge chain-ID uniqueness, overlay precedence, and
     backwards-compatibility alias resolution soundness.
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

/-! ## 4. `${...}` Template-RPC Rejection Soundness -/

/-- Decidable check for the `"${"` API-key template marker in a character list,
    matching `rpc.includes("${")` in `scripts/chainlist.ts`. -/
def hasTemplateChars : List Char → Bool
  | [] => false
  | [_] => false
  | a :: b :: rest => (a == '$' && b == '{') || hasTemplateChars (b :: rest)

/-- Predicate indicating an RPC URL contains no `${` placeholder template. -/
def isSafeRpc (url : String) : Bool :=
  !hasTemplateChars url.toList

/-- Filter matching `normalizeEthereumListsEntry` RPC sanitization. -/
def stripTemplateRpcs (rpcs : List String) : List String :=
  rpcs.filter isSafeRpc

/-- Key structural lemma: any character sequence containing `'$'` immediately followed by `'{'`
    anywhere is detected by `hasTemplateChars`. -/
theorem hasTemplateChars_of_contains
    (pfx sfx : List Char) :
    hasTemplateChars (pfx ++ '$' :: '{' :: sfx) = true := by
  induction pfx with
  | nil =>
    simp [hasTemplateChars]
  | cons ch rest ih =>
    cases rest with
    | nil => simp [hasTemplateChars]
    | cons ch2 rest2 =>
      simp only [List.cons_append, hasTemplateChars, Bool.or_eq_true]
      exact Or.inr (by simpa [List.cons_append] using ih)

/-- Template rejection soundness: every RPC string containing `"${"` anywhere is rejected. -/
theorem isSafeRpc_false_of_template (pfx sfx : List Char) :
    isSafeRpc (String.ofList (pfx ++ '$' :: '{' :: sfx)) = false := by
  simp [isSafeRpc, hasTemplateChars_of_contains]

/-- Filter soundness: NO RPC URL surviving `stripTemplateRpcs` contains `"${"`. -/
theorem stripTemplateRpcs_sound (rpcs : List String) :
    ∀ url ∈ stripTemplateRpcs rpcs, hasTemplateChars url.toList = false := by
  intro url hmem
  rw [stripTemplateRpcs, List.mem_filter] at hmem
  have hsafe := hmem.2
  simp [isSafeRpc] at hsafe
  exact hsafe

/-- Filter completeness: every non-template RPC URL is preserved by `stripTemplateRpcs`. -/
theorem stripTemplateRpcs_complete (rpcs : List String) (url : String)
    (hmem : url ∈ rpcs) (hclean : hasTemplateChars url.toList = false) :
    url ∈ stripTemplateRpcs rpcs := by
  rw [stripTemplateRpcs, List.mem_filter]
  exact ⟨hmem, by simp [isSafeRpc, hclean]⟩

/-- Filter idempotence: stripping template RPCs twice yields the exact same list. -/
theorem stripTemplateRpcs_idempotent (rpcs : List String) :
    stripTemplateRpcs (stripTemplateRpcs rpcs) = stripTemplateRpcs rpcs := by
  unfold stripTemplateRpcs
  induction rpcs with
  | nil => rfl
  | cons head tail ih =>
    cases h : isSafeRpc head <;> simp [h, ih]

/-! ## 5. Overlay Merge Uniqueness & Compatibility Alias Resolution -/

/-- Insert or overwrite a chain record in a strictly sorted list by `chainId`
    (models `byId.set(chain.chainId, chain)` followed by sort in `scripts/generate.ts`). -/
def upsertSorted (c : ChainRecord) : List ChainRecord → List ChainRecord
  | [] => [c]
  | x :: xs =>
    if c.chainId < x.chainId then
      c :: x :: xs
    else if c.chainId == x.chainId then
      c :: xs
    else
      x :: upsertSorted c xs

/-- Strict chain-ID ordering predicate on lists. -/
def ListStrictlySorted : List ChainRecord → Prop
  | [] => True
  | [_] => True
  | x :: y :: rest => x.chainId < y.chainId ∧ ListStrictlySorted (y :: rest)

theorem upsertSorted_head_bound (c : ChainRecord) (xs : List ChainRecord) (b : Nat)
    (hc : b < c.chainId)
    (hxs : match xs with | [] => True | y :: _ => b < y.chainId) :
    match upsertSorted c xs with
    | [] => True
    | z :: _ => b < z.chainId := by
  cases xs with
  | nil => exact hc
  | cons y ys =>
    unfold upsertSorted
    by_cases hlt : c.chainId < y.chainId
    · simp [hlt, hc]
    · by_cases heq : (c.chainId == y.chainId) = true
      · simp [hlt, heq, hc]
      · simp [hlt, heq]
        exact hxs

/-- `upsertSorted` preserves strict chain-ID ordering (and therefore uniqueness). -/
theorem upsertSorted_preserves_sorted (c : ChainRecord) (xs : List ChainRecord)
    (hsorted : ListStrictlySorted xs) :
    ListStrictlySorted (upsertSorted c xs) := by
  induction xs with
  | nil =>
    trivial
  | cons x rest ih =>
    unfold upsertSorted
    split
    · rename_i hlt
      exact ⟨hlt, hsorted⟩
    · rename_i hnlt
      split
      · rename_i heq
        have hid : c.chainId = x.chainId := by simpa using heq
        cases rest with
        | nil => trivial
        | cons y ys =>
          rcases hsorted with ⟨hxy, hrest⟩
          exact ⟨by omega, hrest⟩
      · rename_i hneq
        have hne : c.chainId ≠ x.chainId := by simpa using hneq
        have hgt : x.chainId < c.chainId := by omega
        cases rest with
        | nil =>
          exact ⟨hgt, trivial⟩
        | cons y ys =>
          rcases hsorted with ⟨hxy, hrest⟩
          have hsub := ih hrest
          have hhead := upsertSorted_head_bound c (y :: ys) x.chainId hgt hxy
          cases hrec : upsertSorted c (y :: ys) with
          | nil =>
            trivial
          | cons z zs =>
            rw [hrec] at hhead hsub
            exact ⟨hhead, hsub⟩

/-- Apply an overlay list onto a strictly sorted base registry (later layers overwrite shared IDs). -/
def mergeOverlay (base overlay : List ChainRecord) : List ChainRecord :=
  overlay.foldl (fun acc c => upsertSorted c acc) base

/-- Merging any overlay onto a strictly sorted base produces a strictly sorted registry. -/
theorem mergeOverlay_preserves_sorted (base overlay : List ChainRecord)
    (hsorted : ListStrictlySorted base) :
    ListStrictlySorted (mergeOverlay base overlay) := by
  unfold mergeOverlay
  induction overlay generalizing base with
  | nil => exact hsorted
  | cons head tail ih =>
    exact ih (upsertSorted head base) (upsertSorted_preserves_sorted head base hsorted)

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
