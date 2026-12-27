/-
  ChainsFormal.Witness: constructive non-vacuity.

  Every universally quantified theorem in this library assumes `StrictlySorted`,
  `AllPositive`, `AllSafe`, or `ValidId`. This module exhibits a concrete registry
  that satisfies all of them and derives concrete hit, miss, guard, template, and
  overlay facts from the general theorems, so none of them holds vacuously.
-/
import ChainsFormal.Parity
import ChainsFormal.TemplateRpc
import ChainsFormal.Alias

namespace ChainsFormal.Witness

open ChainsFormal

def eth : ChainRecord := ⟨1, "eth", []⟩
def oeth : ChainRecord := ⟨10, "oeth", []⟩
def flr : ChainRecord := ⟨14, "flr", []⟩
def hyperEvmBase : ChainRecord := ⟨999, "wan-test", []⟩
def hyperEvmOverlay : ChainRecord := ⟨999, "hyper_evm", []⟩

def demoList : List ChainRecord := [eth, oeth, flr]
def demo : Array ChainRecord := demoList.toArray

theorem demo_listSorted : ListStrictlySorted demoList := by
  show eth.chainId < oeth.chainId ∧ oeth.chainId < flr.chainId ∧ True
  exact ⟨by decide, by decide, trivial⟩

theorem demo_valid : ∀ c ∈ demoList, ValidId c := by
  intro c hc
  simp only [demoList, List.mem_cons, List.not_mem_nil, or_false] at hc
  rcases hc with h | h | h <;> subst h <;> exact ⟨by decide, by decide⟩

/-- The sortedness hypothesis is satisfiable. -/
theorem demo_sorted : StrictlySorted demo :=
  strictlySorted_toArray demoList demo_listSorted

/-- The positivity hypothesis is satisfiable. -/
theorem demo_positive : AllPositive demo :=
  fun i hi => (forall_getElem_toArray demoList ValidId demo_valid i hi).1

/-- The safe-integer hypothesis is satisfiable. -/
theorem demo_safe : AllSafe demo :=
  fun i hi => (forall_getElem_toArray demoList ValidId demo_valid i hi).2

/-- The executable sortedness check accepts the witness registry. -/
theorem demo_sortedB : strictlySortedB demoList = true :=
  (strictlySortedB_iff demoList).mpr demo_listSorted

/-- A concrete hit through the Zig/Go binary search. -/
theorem demo_hit : binarySearch demo 10 = some oeth :=
  binarySearch_complete demo demo_sorted (k := 1) (by decide)

/-- A concrete miss through the Zig/Go binary search. -/
theorem demo_miss : binarySearch demo 2 = none := by
  apply binarySearch_none_of_absent
  intro i hi
  refine forall_getElem_toArray demoList (fun c => c.chainId ≠ 2) ?_ i hi
  intro c hc
  simp only [demoList, List.mem_cons, List.not_mem_nil, or_false] at hc
  rcases hc with h | h | h <;> subst h <;> decide

/-- TypeScript and Zig/Go agree on the concrete hit. -/
theorem demo_ts_hit : tsGetChainById demo (.int 10) = some oeth := by
  have h := ts_eq_binarySearch demo demo_sorted demo_positive demo_safe 10
  rw [demo_hit] at h
  exact h

/-- The TypeScript guard rejects `0`, negatives, unsafe integers, and non-integers. -/
theorem demo_ts_rejects :
    tsGetChainById demo (.int 0) = none ∧
      tsGetChainById demo (.int (-1)) = none ∧
      tsGetChainById demo (.int 9007199254740992) = none ∧
      tsGetChainById demo .nonInteger = none :=
  ⟨tsGetChainById_nonPositive demo 0 (by decide),
    tsGetChainById_nonPositive demo (-1) (by decide),
    tsGetChainById_unsafe demo 9007199254740992 (by decide),
    tsGetChainById_nonInteger demo⟩

/-- Two probes suffice for the three-chain witness registry, because `3 < 2^2`. -/
theorem demo_probes : binarySearchProbes demo 14 0 demo.size (Nat.le_refl _) ≤ 2 :=
  binarySearch_probes_le demo 14 2 (by decide)

/-- A `${...}` API-key template RPC is rejected. -/
theorem demo_template_rejected :
    isSafeRpc (String.ofList ("https://rpc.example/".toList ++ '$' :: '{' :: "API_KEY}".toList))
      = false :=
  isSafeRpc_false_of_template _ _

/-- A plain RPC character sequence is accepted, so the filter is not constantly false. -/
theorem demo_plain_accepted : hasTemplateChars ['h', 't', 't', 'p', 's', ':', '/', '/', 'x'] = false := by
  decide

/-- The generation guard allows literal dollars and closing braces.
    The repeated endpoint also keeps its position. -/
theorem demo_literal_rpc_list :
    stripTemplateRpcs ["https://fixture/$", "https://fixture/}", "https://fixture/$"] =
      ["https://fixture/$", "https://fixture/}", "https://fixture/$"] := by
  apply (stripTemplateRpcs_eq_self_iff _).mpr
  intro url mem
  simp only [List.mem_cons, List.not_mem_nil, or_false] at mem
  rcases mem with rfl | rfl | rfl <;> decide

/-- Overlay precedence on a shared chain ID: the overlay record is present and the
    base record it replaced is not. -/
theorem demo_overlay_wins :
    hyperEvmOverlay ∈ mergeOverlay [eth, hyperEvmBase] [hyperEvmOverlay] ∧
      hyperEvmBase ∉ mergeOverlay [eth, hyperEvmBase] [hyperEvmOverlay] := by
  have hsorted : ListStrictlySorted (mergeOverlay [eth, hyperEvmBase] [hyperEvmOverlay]) :=
    mergeOverlay_preserves_sorted _ _ (by
      show eth.chainId < hyperEvmBase.chainId ∧ True
      exact ⟨by decide, trivial⟩)
  have hmem : hyperEvmOverlay ∈ mergeOverlay [eth, hyperEvmBase] [hyperEvmOverlay] :=
    mem_mergeOverlay_of_overlay [hyperEvmOverlay] hyperEvmOverlay _
      (List.pairwise_singleton _ _) (List.mem_cons.mpr (Or.inl rfl))
  refine ⟨hmem, ?_⟩
  intro hbase
  have heq := listStrictlySorted_unique _ hsorted hyperEvmBase hyperEvmOverlay hbase hmem rfl
  exact absurd heq (by decide)

/-- The end-to-end parity theorem applies to the witness layers. -/
theorem demo_parity (target : Nat) :
    tsGetChainById (buildRegistry [] demoList []) (.int (target : Int)) =
        binarySearch (buildRegistry [] demoList []) target ∧
      binarySearch (buildRegistry [] demoList []) target =
        lookupLinear (buildRegistry [] demoList []) target :=
  registry_cross_language_parity [] demoList []
    (fun c hc => by cases hc) demo_valid (fun c hc => by cases hc) target

end ChainsFormal.Witness
