/-
  ChainsFormal.Merge: the overlay merge in scripts/generate.ts
  (`byId.set(chain.chainId, chain)` per layer, then sort by `chainId`).

  Proves that merging preserves strict ordering, that an overlay record replaces
  the base record on a shared chain ID, that base records on other IDs survive,
  and that every merged record originates from one of the layers.
-/
import ChainsFormal.Registry

namespace ChainsFormal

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

/-! ## Overlay precedence and provenance -/

/-- The upserted record is present in the result. -/
theorem mem_upsertSorted_self (c : ChainRecord) (xs : List ChainRecord) :
    c ∈ upsertSorted c xs := by
  induction xs with
  | nil => exact List.mem_cons.mpr (Or.inl rfl)
  | cons x rest ih =>
    unfold upsertSorted
    split
    · exact List.mem_cons.mpr (Or.inl rfl)
    · split
      · exact List.mem_cons.mpr (Or.inl rfl)
      · exact List.mem_cons.mpr (Or.inr ih)

/-- Records on other chain IDs survive an upsert. -/
theorem mem_upsertSorted_of_ne (c x : ChainRecord) (xs : List ChainRecord) :
    x ∈ xs → x.chainId ≠ c.chainId → x ∈ upsertSorted c xs := by
  induction xs with
  | nil =>
    intro hx _
    cases hx
  | cons y rest ih =>
    intro hx hne
    unfold upsertSorted
    split
    · exact List.mem_cons.mpr (Or.inr hx)
    · split
      · rename_i heq
        have hid : c.chainId = y.chainId := by simpa using heq
        rcases List.mem_cons.mp hx with hxy | hmem
        · have hsame : x.chainId = c.chainId := by
            rw [hxy]
            exact hid.symm
          exact absurd hsame hne
        · exact List.mem_cons.mpr (Or.inr hmem)
      · rcases List.mem_cons.mp hx with hxy | hmem
        · exact List.mem_cons.mpr (Or.inl hxy)
        · exact List.mem_cons.mpr (Or.inr (ih hmem hne))

/-- Every record in an upsert result is the upserted record or a prior record. -/
theorem mem_upsertSorted_inv (c y : ChainRecord) (xs : List ChainRecord) :
    y ∈ upsertSorted c xs → y = c ∨ y ∈ xs := by
  induction xs with
  | nil =>
    intro h
    unfold upsertSorted at h
    rcases List.mem_cons.mp h with h1 | h1
    · exact Or.inl h1
    · cases h1
  | cons x rest ih =>
    intro h
    unfold upsertSorted at h
    split at h
    · rcases List.mem_cons.mp h with h1 | h1
      · exact Or.inl h1
      · exact Or.inr h1
    · split at h
      · rcases List.mem_cons.mp h with h1 | h1
        · exact Or.inl h1
        · exact Or.inr (List.mem_cons.mpr (Or.inr h1))
      · rcases List.mem_cons.mp h with h1 | h1
        · exact Or.inr (List.mem_cons.mpr (Or.inl h1))
        · rcases ih h1 with h2 | h2
          · exact Or.inl h2
          · exact Or.inr (List.mem_cons.mpr (Or.inr h2))

/-- A base record whose chain ID no overlay record shares survives the merge. -/
theorem mem_mergeOverlay_of_base (overlay : List ChainRecord) (x : ChainRecord) :
    ∀ base : List ChainRecord, x ∈ base → (∀ c ∈ overlay, c.chainId ≠ x.chainId) →
      x ∈ mergeOverlay base overlay := by
  induction overlay with
  | nil =>
    intro base hx _
    exact hx
  | cons head tail ih =>
    intro base hx hfresh
    have hhead : head.chainId ≠ x.chainId := hfresh head (List.mem_cons.mpr (Or.inl rfl))
    exact ih (upsertSorted head base)
      (mem_upsertSorted_of_ne head x base hx (fun h => hhead h.symm))
      (fun c hc => hfresh c (List.mem_cons.mpr (Or.inr hc)))

/-- Overlay precedence: every record of an overlay layer with pairwise distinct chain
    IDs (which `parseSnapshot` enforces) is present in the merged registry. -/
theorem mem_mergeOverlay_of_overlay (overlay : List ChainRecord) (c : ChainRecord) :
    ∀ base : List ChainRecord, overlay.Pairwise (fun a b => a.chainId ≠ b.chainId) →
      c ∈ overlay → c ∈ mergeOverlay base overlay := by
  induction overlay with
  | nil =>
    intro base _ hc
    cases hc
  | cons head tail ih =>
    intro base hdistinct hc
    have hp := List.pairwise_cons.mp hdistinct
    rcases List.mem_cons.mp hc with hch | hmem
    · rw [hch]
      exact mem_mergeOverlay_of_base tail head (upsertSorted head base)
        (mem_upsertSorted_self head base) (fun t ht => (hp.1 t ht).symm)
    · exact ih (upsertSorted head base) hp.2 hmem

/-- Provenance: every merged record comes from the base or from the overlay. -/
theorem mem_mergeOverlay_inv (overlay : List ChainRecord) (y : ChainRecord) :
    ∀ base : List ChainRecord, y ∈ mergeOverlay base overlay → y ∈ base ∨ y ∈ overlay := by
  induction overlay with
  | nil =>
    intro base h
    exact Or.inl h
  | cons head tail ih =>
    intro base h
    rcases ih (upsertSorted head base) h with h1 | h1
    · rcases mem_upsertSorted_inv head y base h1 with h2 | h2
      · exact Or.inr (List.mem_cons.mpr (Or.inl h2))
      · exact Or.inl h2
    · exact Or.inr (List.mem_cons.mpr (Or.inr h1))

/-- Any per-record invariant that holds on every layer holds on the merged registry. -/
theorem mergeOverlay_forall (p : ChainRecord → Prop) (base overlay : List ChainRecord)
    (hbase : ∀ c ∈ base, p c) (hoverlay : ∀ c ∈ overlay, p c) :
    ∀ c ∈ mergeOverlay base overlay, p c := by
  intro c hc
  rcases mem_mergeOverlay_inv overlay c base hc with h | h
  · exact hbase c h
  · exact hoverlay c h

/-- Within a strictly sorted registry a chain ID identifies one record, so the
    overlay record is the only record carrying its chain ID after the merge. -/
theorem listStrictlySorted_unique (l : List ChainRecord) (h : ListStrictlySorted l)
    (a b : ChainRecord) (ha : a ∈ l) (hb : b ∈ l) (hid : a.chainId = b.chainId) : a = b := by
  obtain ⟨i, hi, hai⟩ := List.getElem_of_mem ha
  obtain ⟨j, hj, hbj⟩ := List.getElem_of_mem hb
  by_cases hlt : i < j
  · have hord := listStrictlySorted_get_lt l h i j hlt hj
    rw [hai, hbj] at hord
    omega
  · by_cases hgt : j < i
    · have hord := listStrictlySorted_get_lt l h j i hgt hi
      rw [hai, hbj] at hord
      omega
    · have hij : i = j := by omega
      subst hij
      exact hai.symm.trans hbj

end ChainsFormal
