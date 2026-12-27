/-
  ChainsFormal.TemplateRpc: Bare and dollar-prefixed API-key template rejection
  (`normalizeEthereumListsEntry` in scripts/chainlist.ts) and the HTTP(S) scheme
  filter (`httpRpcs` in scripts/generate.ts) applied to the Zig and Go targets.
-/
import ChainsFormal.Registry

namespace ChainsFormal

/-! ## 4. Bare and dollar-prefixed Template-RPC Rejection Soundness -/

/-- Match the raw opening brace in both bare and dollar-prefixed templates,
    as in rpc.includes("{") in scripts/chainlist.ts. -/
def hasTemplateChars : List Char → Bool
  | [] => false
  | a :: rest => a == '{' || hasTemplateChars rest

/-- Predicate indicating an RPC URL contains no `{` placeholder template. -/
def isSafeRpc (url : String) : Bool :=
  !hasTemplateChars url.toList

/-- Filter matching `normalizeEthereumListsEntry` RPC sanitization. -/
def stripTemplateRpcs (rpcs : List String) : List String :=
  rpcs.filter isSafeRpc

/-- Every raw opening brace is detected, including a trailing one. -/
theorem hasTemplateChars_of_brace (pfx sfx : List Char) :
    hasTemplateChars (pfx ++ '{' :: sfx) = true := by
  induction pfx with
  | nil => simp [hasTemplateChars]
  | cons ch rest ih => simp [hasTemplateChars, ih]

theorem hasTemplateChars_of_contains (pfx sfx : List Char) :
    hasTemplateChars (pfx ++ '$' :: '{' :: sfx) = true := by
  simpa using hasTemplateChars_of_brace (pfx ++ ['$']) sfx

theorem isSafeRpc_false_of_brace (pfx sfx : List Char) :
    isSafeRpc (String.ofList (pfx ++ '{' :: sfx)) = false := by
  simp [isSafeRpc, hasTemplateChars_of_brace]

theorem isSafeRpc_false_of_template (pfx sfx : List Char) :
    isSafeRpc (String.ofList (pfx ++ '$' :: '{' :: sfx)) = false := by
  simp [isSafeRpc, hasTemplateChars_of_contains]

/-- Filter soundness: NO RPC URL surviving `stripTemplateRpcs` contains `"{"`. -/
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

/-- The character scanner is exact, including for non-ASCII strings. -/
theorem hasTemplateChars_false_iff (cs : List Char) :
    hasTemplateChars cs = false ↔ '{' ∉ cs := by
  induction cs with
  | nil => simp [hasTemplateChars]
  | cons ch rest ih =>
    by_cases h : ch = '{'
    · simp [hasTemplateChars, h]
    · simp [hasTemplateChars, h, Ne.symm h, ih]

/-- The generation guard accepts exactly the lists left unchanged by
    normalization. This preserves order and duplicates, not just membership. -/
theorem stripTemplateRpcs_eq_self_iff (urls : List String) :
    stripTemplateRpcs urls = urls ↔ ∀ url ∈ urls, '{' ∉ url.toList := by
  constructor
  · intro h url mem
    exact (hasTemplateChars_false_iff _).mp
      (stripTemplateRpcs_sound urls url (by rw [h]; exact mem))
  · intro clean
    induction urls with
    | nil => rfl
    | cons url rest ih =>
      have keep := (hasTemplateChars_false_iff _).mpr (clean url (by simp))
      have tail := ih (fun u hu => clean u (List.mem_cons_of_mem _ hu))
      simp only [stripTemplateRpcs] at tail ⊢
      rw [List.filter_cons_of_pos (by simp [isSafeRpc, keep]), tail]

/-- Filter idempotence: stripping template RPCs twice yields the exact same list. -/
theorem stripTemplateRpcs_idempotent (rpcs : List String) :
    stripTemplateRpcs (stripTemplateRpcs rpcs) = stripTemplateRpcs rpcs := by
  unfold stripTemplateRpcs
  induction rpcs with
  | nil => rfl
  | cons head tail ih =>
    cases h : isSafeRpc head <;> simp [h, ih]

/-! ## HTTP(S) scheme filter for the Zig and Go targets -/

/-- `rpc.startsWith("https://") || rpc.startsWith("http://")` on character lists. -/
def isHttpChars (cs : List Char) : Bool :=
  "https://".toList.isPrefixOf cs || "http://".toList.isPrefixOf cs

/-- Scheme predicate matching `httpRpcs` in scripts/generate.ts. -/
def isHttpRpc (url : String) : Bool :=
  isHttpChars url.toList

/-- Filter matching `httpRpcs`: the RPC list emitted into `src/chains.zig` and `src/chains.go`. -/
def httpRpcs (rpcs : List String) : List String :=
  rpcs.filter isHttpRpc

/-- Every RPC emitted for Zig and Go carries an HTTP(S) scheme. -/
theorem httpRpcs_sound (rpcs : List String) :
    ∀ url ∈ httpRpcs rpcs, isHttpRpc url = true := by
  intro url hmem
  rw [httpRpcs, List.mem_filter] at hmem
  exact hmem.2

/-- The scheme filter never reintroduces a template RPC: filtering a template-free
    list for HTTP(S) leaves it template-free. -/
theorem httpRpcs_preserves_template_free (rpcs : List String)
    (hclean : ∀ url ∈ rpcs, hasTemplateChars url.toList = false) :
    ∀ url ∈ httpRpcs rpcs, hasTemplateChars url.toList = false := by
  intro url hmem
  rw [httpRpcs, List.mem_filter] at hmem
  exact hclean url hmem.1

/-- The pipeline `stripTemplateRpcs` then `httpRpcs` yields only template-free HTTP(S) URLs. -/
theorem httpRpcs_stripTemplateRpcs_sound (rpcs : List String) :
    ∀ url ∈ httpRpcs (stripTemplateRpcs rpcs),
      isHttpRpc url = true ∧ hasTemplateChars url.toList = false := by
  intro url hmem
  exact ⟨httpRpcs_sound _ url hmem,
    httpRpcs_preserves_template_free _ (stripTemplateRpcs_sound rpcs) url hmem⟩

/-- The two filters keep exactly the template-free HTTP(S) URLs from the input. -/
theorem httpRpcs_stripTemplateRpcs_mem_iff (rpcs : List String) (url : String) :
    url ∈ httpRpcs (stripTemplateRpcs rpcs) ↔
      url ∈ rpcs ∧ isSafeRpc url = true ∧ isHttpRpc url = true := by
  simp only [httpRpcs, stripTemplateRpcs, List.mem_filter, and_assoc]

/-- Sanitizing chunks independently preserves order across chunk boundaries. -/
theorem stripTemplateRpcs_append (a b : List String) :
    stripTemplateRpcs (a ++ b) = stripTemplateRpcs a ++ stripTemplateRpcs b := by
  simp [stripTemplateRpcs]

/-- The HTTP projection may run before sanitization without changing order
    or multiplicity, including repeated endpoints. -/
theorem httpRpcs_strip_commute (urls : List String) :
    httpRpcs (stripTemplateRpcs urls) = stripTemplateRpcs (httpRpcs urls) := by
  unfold httpRpcs stripTemplateRpcs
  simp only [List.filter_filter]
  congr 1
  funext url
  exact Bool.and_comm _ _

theorem httpRpcs_idempotent (urls : List String) :
    httpRpcs (httpRpcs urls) = httpRpcs urls := by
  unfold httpRpcs
  induction urls with
  | nil => rfl
  | cons url rest ih =>
    cases h : isHttpRpc url <;> simp [h, ih]

/-- A second generation pass over already projected RPCs is a no-op. -/
theorem projected_rpcs_fixed (urls : List String) :
    httpRpcs (stripTemplateRpcs (httpRpcs (stripTemplateRpcs urls))) =
      httpRpcs (stripTemplateRpcs urls) := by
  rw [← httpRpcs_strip_commute (stripTemplateRpcs urls),
    stripTemplateRpcs_idempotent, httpRpcs_idempotent]

/-- Endpoint selection can only shorten a record's RPC list. -/
theorem projected_rpcs_length (urls : List String) :
    (httpRpcs (stripTemplateRpcs urls)).length ≤ urls.length := by
  unfold httpRpcs stripTemplateRpcs
  exact Nat.le_trans (List.length_filter_le isHttpRpc _) (List.length_filter_le isSafeRpc urls)

end ChainsFormal
