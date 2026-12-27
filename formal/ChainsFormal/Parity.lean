/-
  ChainsFormal.Parity: cross-language lookup parity and the end-to-end registry
  theorem.

  `buildRegistry` composes the three data layers exactly as scripts/generate.ts
  does: `data/compatibility.json` (lowest precedence), then
  `data/ethereum-lists.json`, then `data/chainlist.json` (highest precedence).
  The theorems below state that the TypeScript guard-plus-index lookup and the
  Zig/Go binary search return the same record for every unsigned chain ID.
-/
import ChainsFormal.BinarySearch
import ChainsFormal.Merge
import ChainsFormal.TsGuard

namespace ChainsFormal

/-- TypeScript `getChainById` agrees with Zig `getChainById` / Go `GetChainByID` on
    every natural-number chain ID, including IDs above `Number.MAX_SAFE_INTEGER`
    (where both sides return nothing because no registry ID is that large). -/
theorem ts_eq_binarySearch (arr : Array ChainRecord)
    (hsorted : StrictlySorted arr) (hpos : AllPositive arr) (hsafe : AllSafe arr)
    (target : Nat) :
    tsGetChainById arr (.int (target : Int)) = binarySearch arr target := by
  by_cases hzero : target = 0
  · rw [tsGetChainById_nonPositive arr (target : Int) (by omega)]
    symm
    apply binarySearch_none_of_absent
    intro i hi hid
    have hne := allPositive_excludes_zero arr hpos i hi
    omega
  · by_cases hbig : 9007199254740991 < target
    · rw [tsGetChainById_unsafe arr (target : Int) (by omega)]
      symm
      apply binarySearch_none_of_absent
      intro i hi hid
      have hle := hsafe i hi
      omega
    · rw [tsGetChainById_safe arr target (by omega) (by omega)]
      exact (binarySearch_eq_lookupLinear arr hsorted target).symm

/-- Merge the three data layers in generator precedence order. -/
def buildRegistryList (compat ethereumLists chainlist : List ChainRecord) : List ChainRecord :=
  mergeOverlay (mergeOverlay (mergeOverlay [] compat) ethereumLists) chainlist

/-- The generated registry array (`allChains` / `all_chains` / `AllChains`). -/
def buildRegistry (compat ethereumLists chainlist : List ChainRecord) : Array ChainRecord :=
  (buildRegistryList compat ethereumLists chainlist).toArray

/-- The merged registry is strictly sorted for arbitrary layers. -/
theorem buildRegistryList_sorted (compat ethereumLists chainlist : List ChainRecord) :
    ListStrictlySorted (buildRegistryList compat ethereumLists chainlist) := by
  unfold buildRegistryList
  exact mergeOverlay_preserves_sorted _ chainlist
    (mergeOverlay_preserves_sorted _ ethereumLists
      (mergeOverlay_preserves_sorted [] compat trivial))

theorem buildRegistry_strictlySorted (compat ethereumLists chainlist : List ChainRecord) :
    StrictlySorted (buildRegistry compat ethereumLists chainlist) :=
  strictlySorted_toArray _ (buildRegistryList_sorted compat ethereumLists chainlist)

/-- Chain-ID uniqueness of the generated registry: two indices with equal IDs coincide. -/
theorem buildRegistry_unique_ids (compat ethereumLists chainlist : List ChainRecord)
    {i j : Nat}
    (hi : i < (buildRegistry compat ethereumLists chainlist).size)
    (hj : j < (buildRegistry compat ethereumLists chainlist).size)
    (heq : (buildRegistry compat ethereumLists chainlist)[i].chainId =
      (buildRegistry compat ethereumLists chainlist)[j].chainId) : i = j :=
  strictlySorted_unique_ids _ (buildRegistry_strictlySorted compat ethereumLists chainlist) hi hj heq

/-- A per-record invariant that `validateChain` establishes on every layer holds on
    every record of the generated registry. -/
theorem buildRegistryList_forall (p : ChainRecord → Prop)
    (compat ethereumLists chainlist : List ChainRecord)
    (hcompat : ∀ c ∈ compat, p c) (heth : ∀ c ∈ ethereumLists, p c)
    (hchainlist : ∀ c ∈ chainlist, p c) :
    ∀ c ∈ buildRegistryList compat ethereumLists chainlist, p c := by
  unfold buildRegistryList
  exact mergeOverlay_forall p _ chainlist
    (mergeOverlay_forall p _ ethereumLists
      (mergeOverlay_forall p [] compat (fun c hc => by cases hc) hcompat) heth)
    hchainlist

/-- Highest-precedence layer wins: every DefiLlama Chainlist record is in the registry. -/
theorem buildRegistryList_chainlist_wins (compat ethereumLists chainlist : List ChainRecord)
    (hdistinct : chainlist.Pairwise (fun a b => a.chainId ≠ b.chainId))
    (c : ChainRecord) (hc : c ∈ chainlist) :
    c ∈ buildRegistryList compat ethereumLists chainlist := by
  unfold buildRegistryList
  exact mem_mergeOverlay_of_overlay chainlist c _ hdistinct hc

/-- An ethereum-lists record is in the registry unless Chainlist overrides its chain ID. -/
theorem buildRegistryList_ethereumLists_kept (compat ethereumLists chainlist : List ChainRecord)
    (hdistinct : ethereumLists.Pairwise (fun a b => a.chainId ≠ b.chainId))
    (c : ChainRecord) (hc : c ∈ ethereumLists)
    (hfresh : ∀ o ∈ chainlist, o.chainId ≠ c.chainId) :
    c ∈ buildRegistryList compat ethereumLists chainlist := by
  unfold buildRegistryList
  exact mem_mergeOverlay_of_base chainlist c _
    (mem_mergeOverlay_of_overlay ethereumLists c _ hdistinct hc) hfresh

/-- A compatibility record (a chain removed upstream) stays exported unless a newer
    layer still defines its chain ID. -/
theorem buildRegistryList_compat_kept (compat ethereumLists chainlist : List ChainRecord)
    (hdistinct : compat.Pairwise (fun a b => a.chainId ≠ b.chainId))
    (c : ChainRecord) (hc : c ∈ compat)
    (hfreshEth : ∀ o ∈ ethereumLists, o.chainId ≠ c.chainId)
    (hfreshChainlist : ∀ o ∈ chainlist, o.chainId ≠ c.chainId) :
    c ∈ buildRegistryList compat ethereumLists chainlist := by
  unfold buildRegistryList
  exact mem_mergeOverlay_of_base chainlist c _
    (mem_mergeOverlay_of_base ethereumLists c _
      (mem_mergeOverlay_of_overlay compat c _ hdistinct hc) hfreshEth)
    hfreshChainlist

/-- Validated chain ID: positive and a JavaScript safe integer (`validateChain`). -/
def ValidId (c : ChainRecord) : Prop :=
  0 < c.chainId ∧ c.chainId ≤ 9007199254740991

/-- End-to-end cross-language parity. For any three validated layers, the registry
    produced by the generator's merge answers every chain-ID query identically through
    the TypeScript entry point, the Zig/Go binary search, and the reference index. -/
theorem registry_cross_language_parity (compat ethereumLists chainlist : List ChainRecord)
    (hcompat : ∀ c ∈ compat, ValidId c) (heth : ∀ c ∈ ethereumLists, ValidId c)
    (hchainlist : ∀ c ∈ chainlist, ValidId c) (target : Nat) :
    tsGetChainById (buildRegistry compat ethereumLists chainlist) (.int (target : Int)) =
        binarySearch (buildRegistry compat ethereumLists chainlist) target ∧
      binarySearch (buildRegistry compat ethereumLists chainlist) target =
        lookupLinear (buildRegistry compat ethereumLists chainlist) target := by
  have hsorted := buildRegistry_strictlySorted compat ethereumLists chainlist
  have hvalid := buildRegistryList_forall ValidId compat ethereumLists chainlist
    hcompat heth hchainlist
  have hpos : AllPositive (buildRegistry compat ethereumLists chainlist) :=
    fun i hi => (forall_getElem_toArray _ ValidId hvalid i hi).1
  have hsafe : AllSafe (buildRegistry compat ethereumLists chainlist) :=
    fun i hi => (forall_getElem_toArray _ ValidId hvalid i hi).2
  exact ⟨ts_eq_binarySearch _ hsorted hpos hsafe target,
    binarySearch_eq_lookupLinear _ hsorted target⟩

/-- The highest-priority record is the actual result of both lookup models,
    even when either lower layer contains a different record at that ID. -/
theorem registry_chainlist_lookup (compat ethereumLists chainlist : List ChainRecord)
    (hcompat : ∀ c ∈ compat, ValidId c) (heth : ∀ c ∈ ethereumLists, ValidId c)
    (hchainlist : ∀ c ∈ chainlist, ValidId c)
    (hdistinct : chainlist.Pairwise (fun a b => a.chainId ≠ b.chainId))
    (c : ChainRecord) (hc : c ∈ chainlist) :
    tsGetChainById (buildRegistry compat ethereumLists chainlist) (.int (c.chainId : Int)) =
        some c ∧
      binarySearch (buildRegistry compat ethereumLists chainlist) c.chainId = some c := by
  obtain ⟨hts, hbinary⟩ := registry_cross_language_parity compat ethereumLists chainlist
    hcompat heth hchainlist c.chainId
  have hmem : c ∈ buildRegistry compat ethereumLists chainlist := by
    simpa only [buildRegistry, List.mem_toArray] using
      buildRegistryList_chainlist_wins compat ethereumLists chainlist hdistinct c hc
  obtain ⟨i, hi, hget⟩ := Array.getElem_of_mem hmem
  have hlookup := (lookupLinear_bijection _
    (buildRegistry_strictlySorted compat ethereumLists chainlist) c.chainId c).mpr
      ⟨i, hi, hget, rfl⟩
  exact ⟨hts.trans (hbinary.trans hlookup), hbinary.trans hlookup⟩

/-- A successful lookup cannot synthesize a hybrid record from two layers. -/
theorem registry_lookup_provenance (compat eth top : List ChainRecord) (id : Nat)
    (c : ChainRecord) (hit : binarySearch (buildRegistry compat eth top) id = some c) :
    c ∈ compat ∨ c ∈ eth ∨ c ∈ top := by
  obtain ⟨i, hi, hget, _⟩ := binarySearch_sound _ _ hit
  have hmem : c ∈ buildRegistry compat eth top := by
    rw [← hget]
    exact Array.getElem_mem hi
  have hlist : c ∈ buildRegistryList compat eth top := by
    simpa only [buildRegistry, List.mem_toArray] using hmem
  exact buildRegistryList_forall (fun x => x ∈ compat ∨ x ∈ eth ∨ x ∈ top)
    compat eth top (fun _ h => Or.inl h) (fun _ h => Or.inr (Or.inl h))
    (fun _ h => Or.inr (Or.inr h)) c hlist

/-- Absence from all three inputs proves a miss in the generated registry. -/
theorem registry_lookup_missing (compat eth top : List ChainRecord) (id : Nat)
    (absent : ∀ c : ChainRecord, (c ∈ compat ∨ c ∈ eth ∨ c ∈ top) → c.chainId ≠ id) :
    binarySearch (buildRegistry compat eth top) id = none := by
  cases h : binarySearch (buildRegistry compat eth top) id with
  | none => rfl
  | some c =>
    obtain ⟨_, _, _, hid⟩ := binarySearch_sound _ _ h
    exact False.elim (absent c (registry_lookup_provenance compat eth top id c h) hid)

/-- A surviving member is returned in full by both implementations. -/
theorem registry_member_lookup (compat eth top : List ChainRecord)
    (hc : ∀ c ∈ compat, ValidId c) (he : ∀ c ∈ eth, ValidId c) (ht : ∀ c ∈ top, ValidId c)
    (c : ChainRecord) (mem : c ∈ buildRegistryList compat eth top) :
    tsGetChainById (buildRegistry compat eth top) (.int (c.chainId : Int)) = some c ∧
      binarySearch (buildRegistry compat eth top) c.chainId = some c := by
  obtain ⟨hts, hbinary⟩ := registry_cross_language_parity compat eth top hc he ht c.chainId
  have hmem : c ∈ buildRegistry compat eth top := by
    simpa only [buildRegistry, List.mem_toArray] using mem
  obtain ⟨i, hi, hget⟩ := Array.getElem_of_mem hmem
  have hit := (lookupLinear_bijection _ (buildRegistry_strictlySorted compat eth top)
    c.chainId c).mpr ⟨i, hi, hget, rfl⟩
  exact ⟨hts.trans (hbinary.trans hit), hbinary.trans hit⟩

/-- With no top-layer override, the middle layer is the actual lookup result. -/
theorem registry_ethereum_lookup (compat eth top : List ChainRecord)
    (hc : ∀ c ∈ compat, ValidId c) (he : ∀ c ∈ eth, ValidId c) (ht : ∀ c ∈ top, ValidId c)
    (distinct : eth.Pairwise (fun a b => a.chainId ≠ b.chainId)) (c : ChainRecord)
    (mem : c ∈ eth) (fresh : ∀ x ∈ top, x.chainId ≠ c.chainId) :
    tsGetChainById (buildRegistry compat eth top) (.int (c.chainId : Int)) = some c ∧
      binarySearch (buildRegistry compat eth top) c.chainId = some c :=
  registry_member_lookup compat eth top hc he ht c
    (buildRegistryList_ethereumLists_kept compat eth top distinct c mem fresh)

/-- Removed upstream records can still be looked up by their original IDs. -/
theorem registry_compat_lookup (compat eth top : List ChainRecord)
    (hc : ∀ c ∈ compat, ValidId c) (he : ∀ c ∈ eth, ValidId c) (ht : ∀ c ∈ top, ValidId c)
    (distinct : compat.Pairwise (fun a b => a.chainId ≠ b.chainId)) (c : ChainRecord)
    (mem : c ∈ compat) (fe : ∀ x ∈ eth, x.chainId ≠ c.chainId)
    (ft : ∀ x ∈ top, x.chainId ≠ c.chainId) :
    tsGetChainById (buildRegistry compat eth top) (.int (c.chainId : Int)) = some c ∧
      binarySearch (buildRegistry compat eth top) c.chainId = some c :=
  registry_member_lookup compat eth top hc he ht c
    (buildRegistryList_compat_kept compat eth top distinct c mem fe ft)

/-- A different low-priority record at the winning ID cannot remain in the table. -/
theorem registry_shadowed_record_absent (compat eth top : List ChainRecord)
    (distinct : top.Pairwise (fun a b => a.chainId ≠ b.chainId)) (winner old : ChainRecord)
    (mem : winner ∈ top) (same : old.chainId = winner.chainId) (different : old ≠ winner) :
    old ∉ buildRegistryList compat eth top := by
  intro hold
  exact different (listStrictlySorted_unique _ (buildRegistryList_sorted compat eth top)
    old winner hold (buildRegistryList_chainlist_wins compat eth top distinct winner mem) same)

end ChainsFormal
