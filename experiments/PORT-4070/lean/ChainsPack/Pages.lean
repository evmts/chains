/-
  ChainsPack.Pages: a paged registry answers exactly like the whole registry.

  A page table is a list of `(start, payload)`. Page `i` is responsible for every
  ID in `[start_i, start_{i+1})`, registered or not, so a page that lacks an ID in
  its range is evidence that the whole registry lacks it.
  Records are generic with a key function: the parity theorem uses the
  repository's `ChainRecord`, the executable uses whole JSON records.
-/
namespace ChainsPack

variable {R α β : Type}

/-- Lookup in one record list. -/
def find (key : R → Nat) (recs : List R) (id : Nat) : Option R :=
  recs.find? (fun r => key r == id)

/-- Payload of the last page whose start is at most `id`. -/
def select : List (Nat × α) → Nat → Option α
  | [], _ => none
  | (s, a) :: rest, id =>
    if id < s then none
    else match select rest id with
      | some x => some x
      | none => some a

/-- Every page holds only IDs in its own range, and starts strictly increase. -/
def Covers (key : R → Nat) : List (Nat × List R) → Prop
  | [] => True
  | [(s, recs)] => ∀ r ∈ recs, s ≤ key r
  | (s, recs) :: (s', recs') :: rest =>
    s < s' ∧ (∀ r ∈ recs, s ≤ key r ∧ key r < s') ∧ Covers key ((s', recs') :: rest)

/-- Executable form of `Covers`, run by `pack_oracle` on the shipped pack. -/
def coversB (key : R → Nat) : List (Nat × List R) → Bool
  | [] => true
  | [(s, recs)] => recs.all fun r => decide (s ≤ key r)
  | (s, recs) :: (s', recs') :: rest =>
    decide (s < s') && (recs.all fun r => decide (s ≤ key r) && decide (key r < s')) &&
      coversB key ((s', recs') :: rest)

theorem coversB_iff (key : R → Nat) (pages : List (Nat × List R)) :
    coversB key pages = true ↔ Covers key pages := by
  induction pages with
  | nil => simp [coversB, Covers]
  | cons p rest ih =>
    obtain ⟨s, recs⟩ := p
    cases rest with
    | nil => simp [coversB, Covers]
    | cons q rest =>
      obtain ⟨s', recs'⟩ := q
      simp only [coversB, Covers, Bool.and_eq_true, ih, decide_eq_true_eq, List.all_eq_true,
        and_assoc]

/-- The registry a page table represents. -/
def registry (pages : List (Nat × List R)) : List R := pages.flatMap Prod.snd

theorem find_none_of (key : R → Nat) (recs : List R) (id : Nat)
    (h : ∀ r ∈ recs, key r ≠ id) : find key recs id = none := by
  unfold find
  rw [List.find?_eq_none]
  intro r hr
  simpa using h r hr

theorem find_append (key : R → Nat) (a b : List R) (id : Nat) :
    find key (a ++ b) id = (find key a id).or (find key b id) := by
  simp [find, List.find?_append]

/-- No record precedes the first page's start. -/
theorem covers_lower (key : R → Nat) :
    ∀ (rest : List (Nat × List R)) (s : Nat) (recs : List R),
      Covers key ((s, recs) :: rest) → ∀ r ∈ registry ((s, recs) :: rest), s ≤ key r := by
  intro rest
  induction rest with
  | nil =>
    intro s recs h r hr
    simp only [registry, List.flatMap_cons, List.flatMap_nil, List.append_nil] at hr
    exact h r hr
  | cons q rest ih =>
    intro s recs h r hr
    obtain ⟨s', recs'⟩ := q
    obtain ⟨hlt, hin, hrest⟩ := h
    simp only [registry, List.flatMap_cons, List.mem_append] at hr
    rcases hr with hr | hr
    · exact (hin r hr).1
    · have := ih s' recs' hrest r (by simpa [registry, List.flatMap_cons] using hr)
      omega

/-- An ID at or after the first start always has a responsible page. -/
theorem select_total (s : Nat) (a : α) (rest : List (Nat × α)) (id : Nat) (h : s ≤ id) :
    ∃ x, select ((s, a) :: rest) id = some x := by
  unfold select
  rw [ite_eq_right (by omega)]
  split
  · exact ⟨_, rfl⟩
  · exact ⟨_, rfl⟩

/-- The responsible page answers for the whole registry, on hits and on misses. -/
theorem select_correct (key : R → Nat) (id : Nat) :
    ∀ (pages : List (Nat × List R)) (recs : List R), Covers key pages →
      select pages id = some recs → find key recs id = find key (registry pages) id := by
  intro pages
  induction pages with
  | nil => intro recs _ h; simp [select] at h
  | cons p rest ih =>
    obtain ⟨s, a⟩ := p
    intro recs hc h
    cases rest with
    | nil =>
      unfold select at h
      split at h
      · contradiction
      · simp only [select, Option.some.injEq] at h
        subst h
        simp [registry]
    | cons q rest =>
      obtain ⟨s', a'⟩ := q
      obtain ⟨_, hin, hrest⟩ := hc
      have hreg : registry ((s, a) :: (s', a') :: rest) =
          a ++ registry ((s', a') :: rest) := by
        simp [registry, List.flatMap_cons]
      rw [hreg, find_append]
      by_cases hid : s' ≤ id
      · obtain ⟨x, hx⟩ := select_total s' a' rest id hid
        have hhere : find key a id = none := find_none_of key a id (by
          intro r hr
          have := (hin r hr).2
          omega)
        unfold select at h
        split at h
        · contradiction
        · rw [hx] at h
          simp only [Option.some.injEq] at h
          subst h
          rw [hhere, Option.none_or]
          exact ih x hrest hx
      · have hnone : select ((s', a') :: rest) id = none := by
          unfold select
          rw [ite_eq_left (by omega)]
        have hlater : find key (registry ((s', a') :: rest)) id = none :=
          find_none_of key _ id (by
            intro r hr
            have := covers_lower key rest s' a' hrest r hr
            omega)
        unfold select at h
        split at h
        · contradiction
        · rw [hnone] at h
          simp only [Option.some.injEq] at h
          subst h
          rw [hlater, Option.or_none]

/-- Selecting commutes with replacing payloads, e.g. pages by their hashes. -/
theorem select_map (f : α → β) (pages : List (Nat × α)) (id : Nat) :
    select (pages.map fun p => (p.1, f p.2)) id = (select pages id).map f := by
  induction pages with
  | nil => rfl
  | cons p rest ih =>
    obtain ⟨s, a⟩ := p
    simp only [List.map_cons, select, ih]
    split
    · rfl
    · cases select rest id <;> rfl

end ChainsPack
