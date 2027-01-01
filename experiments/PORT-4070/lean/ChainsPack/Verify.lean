/-
  ChainsPack.Verify: what a client that trusts only a root hash may conclude.

  `H` is any function; nothing assumes it is injective. The theorems state the
  exact alternative instead: an accepted answer is the registry's answer, or the
  bytes received exhibit a collision of `H`. SHA-256 collision resistance is the
  assumption a deployment adds; it is not proved here.
-/
import ChainsPack.Pages
import ChainsFormal.Parity

namespace ChainsPack

variable {B D R : Type}

/-- Two different byte strings with one hash. -/
def Collision (H : B → D) : Prop := ∃ a b, a ≠ b ∧ H a = H b

/-- What the publisher did: `pages` encoded one by one, the manifest binding each
    start to a page hash, and the root binding the manifest. -/
structure Published (H : B → D) (decM : B → Option (List (Nat × D)))
    (decP : B → Option (List R)) (key : R → Nat) (pages : List (Nat × List R)) where
  manifest : B
  encode : List R → B
  decodes : ∀ recs, decP (encode recs) = some recs
  manifest_ok : decM manifest = some (pages.map fun p => (p.1, H (encode p.2)))
  covers : Covers key pages
  total : ∃ recs rest, pages = (0, recs) :: rest

/-- The client: check the manifest, find the page, check the page, look inside.
    Outer `none` is "rejected", `some none` is a verified miss. -/
def verify [DecidableEq D] (H : B → D) (decM : B → Option (List (Nat × D)))
    (decP : B → Option (List R)) (key : R → Nat) (root : D) (m p : B) (id : Nat) :
    Option (Option R) :=
  if H m = root then
    match decM m with
    | none => none
    | some refs =>
      match select refs id with
      | none => none
      | some h => if H p = h then (decP p).map (fun recs => find key recs id) else none
  else none

section
variable [DecidableEq D] {H : B → D} {decM : B → Option (List (Nat × D))}
  {decP : B → Option (List R)} {key : R → Nat} {pages : List (Nat × List R)}

/-- Soundness for hits and misses, for arbitrary bytes `m` and `p`. -/
theorem verify_sound (pub : Published H decM decP key pages) (m p : B) (id : Nat)
    (ans : Option R) (h : verify H decM decP key (H pub.manifest) m p id = some ans) :
    ans = find key (registry pages) id ∨ Collision H := by
  unfold verify at h
  split at h
  case isFalse => contradiction
  case isTrue hm =>
  by_cases hmeq : m = pub.manifest
  case neg => exact Or.inr ⟨m, pub.manifest, hmeq, hm⟩
  subst hmeq
  rw [pub.manifest_ok] at h
  simp only [select_map (fun recs => H (pub.encode recs))] at h
  cases hs : select pages id with
  | none => simp [hs] at h
  | some recs =>
    simp only [hs, Option.map_some] at h
    split at h
    case isFalse => contradiction
    case isTrue hp =>
    by_cases hpeq : p = pub.encode recs
    · subst hpeq
      rw [pub.decodes] at h
      simp only [Option.map_some, Option.some.injEq] at h
      exact Or.inl (h ▸ select_correct key id pages recs pub.covers hs)
    · exact Or.inr ⟨p, pub.encode recs, hpeq, hp⟩

/-- Completeness: for every ID some published page is accepted with the
    registry's answer, so rejection always means the source was at fault. -/
theorem verify_complete (pub : Published H decM decP key pages) (id : Nat) :
    ∃ p, verify H decM decP key (H pub.manifest) pub.manifest p id =
      some (find key (registry pages) id) := by
  obtain ⟨r0, rest, hpages⟩ := pub.total
  obtain ⟨recs, hs⟩ : ∃ recs, select pages id = some recs := by
    rw [hpages]
    exact select_total 0 r0 rest id (Nat.zero_le id)
  refine ⟨pub.encode recs, ?_⟩
  have hsel : select (pages.map fun p => (p.1, H (pub.encode p.2))) id =
      some (H (pub.encode recs)) := by
    rw [select_map (fun recs => H (pub.encode recs)), hs]
    rfl
  simp [verify, pub.manifest_ok, hsel, pub.decodes,
    select_correct key id pages recs pub.covers hs]

/-- Failover across `(manifest, page)` responses: the first accepted one wins. -/
def resolve (H : B → D) (decM : B → Option (List (Nat × D))) (decP : B → Option (List R))
    (key : R → Nat) (root : D) (responses : List (B × B)) (id : Nat) : Option (Option R) :=
  responses.findSome? fun r => verify H decM decP key root r.1 r.2 id

/-- Any number of faulty mirrors, in any order, cannot change an answer. -/
theorem resolve_sound (pub : Published H decM decP key pages) (responses : List (B × B))
    (id : Nat) (ans : Option R)
    (h : resolve H decM decP key (H pub.manifest) responses id = some ans) :
    ans = find key (registry pages) id ∨ Collision H := by
  obtain ⟨r, _, hr⟩ := List.exists_of_findSome?_eq_some h
  exact verify_sound pub r.1 r.2 id ans hr

/-- One accepted response is enough for an answer, whatever the others return. -/
theorem resolve_live (root : D) (responses : List (B × B)) (r : B × B) (id : Nat)
    (hr : r ∈ responses) (hok : (verify H decM decP key root r.1 r.2 id).isSome) :
    (resolve H decM decP key root responses id).isSome := by
  unfold resolve
  rw [List.findSome?_isSome_iff]
  exact ⟨r, hr, hok⟩
end

/-! ## Agreement with the shipped lookups -/

open ChainsFormal

/-- `find` is the repository's reference lookup on a strictly sorted registry. -/
theorem find_eq_lookupLinear (l : List ChainRecord) (hs : StrictlySorted l.toArray)
    (id : Nat) : find ChainRecord.chainId l id = lookupLinear l.toArray id := by
  cases hf : find ChainRecord.chainId l id with
  | some c =>
    symm
    rw [lookupLinear_bijection l.toArray hs]
    have hid : c.chainId = id := by simpa using List.find?_some hf
    obtain ⟨i, hi, hget⟩ := List.getElem_of_mem (List.mem_of_find?_eq_some hf)
    exact ⟨i, by simpa using hi, by simpa using hget, hid⟩
  | none =>
    symm
    apply lookupLinearFrom_none
    intro i hi _
    have := List.find?_eq_none.mp hf (l[i]'(by simpa using hi)) (List.getElem_mem _)
    simpa using this

/-- An accepted answer is what the shipped Zig and Go `getChainById` return. -/
theorem verify_eq_binarySearch [DecidableEq D] {H : B → D}
    {decM : B → Option (List (Nat × D))} {decP : B → Option (List ChainRecord)}
    {pages : List (Nat × List ChainRecord)}
    (pub : Published H decM decP ChainRecord.chainId pages)
    (hs : StrictlySorted (registry pages).toArray) (m p : B) (id : Nat)
    (ans : Option ChainRecord)
    (h : verify H decM decP ChainRecord.chainId (H pub.manifest) m p id = some ans) :
    ans = binarySearch (registry pages).toArray id ∨ Collision H := by
  rw [binarySearch_eq_lookupLinear _ hs, ← find_eq_lookupLinear _ hs]
  exact verify_sound pub m p id ans h

/-! ## Non-vacuity: a concrete publication, one hit, one miss, one rejection -/

namespace Witness

abbrev Bytes := List (Nat × Nat) ⊕ List Nat
abbrev pagesW : List (Nat × List Nat) := [(0, [1, 5]), (10, [10, 56])]
/-- An injective stand-in hash: the bytes themselves. -/
abbrev decMW : Bytes → Option (List (Nat × Bytes))
  | .inl [(0, 0), (10, 1)] => some [(0, .inr [1, 5]), (10, .inr [10, 56])]
  | _ => none
abbrev decPW : Bytes → Option (List Nat)
  | .inr l => some l
  | _ => none

def pub : Published (fun b : Bytes => b) decMW decPW (fun n => n) pagesW where
  manifest := .inl [(0, 0), (10, 1)]
  encode := .inr
  decodes _ := rfl
  manifest_ok := rfl
  covers := (coversB_iff _ _).mp rfl
  total := ⟨_, _, rfl⟩

example : verify (fun b => b) decMW decPW (fun n => n) pub.manifest pub.manifest
    (.inr [10, 56]) 56 = some (some 56) := by decide
example : verify (fun b => b) decMW decPW (fun n => n) pub.manifest pub.manifest
    (.inr [10, 56]) 57 = some none := by decide
example : verify (fun b => b) decMW decPW (fun n => n) pub.manifest pub.manifest
    (.inr [10]) 56 = none := by decide
example : verify (fun b => b) decMW decPW (fun n => n) pub.manifest pub.manifest
    (.inr [1, 5]) 56 = none := by decide

end Witness
end ChainsPack
