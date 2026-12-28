#!/usr/bin/env python3
"""
@tevm/chains standalone SMT-LIB2 verification suite.

Generates one self-contained `.smt2` file per theorem, solves each with Z3, and
audits the generated chain-ID tables of all three languages against the data
layers.

Every theorem file asserts its hypotheses and the NEGATION of its claim, so the
expected answer is `unsat`: no counterexample exists over the whole bit-precise
input space. Every theorem with hypotheses also gets a vacuity file in
`proofs/vacuity/` that asserts only the hypotheses; its expected answer is
`sat`, which proves the hypotheses are not contradictory.

Two families of theorems:

  * Source-pinned theorems (`proofs/*.smt2`, committed). They model the lookup
    code emitted by `scripts/generate.ts` and the validators in
    `scripts/chainlist.ts`. The exact source span of every modeled function is
    hashed into `model_pins.json`. A changed span fails the suite until a human
    re-reviews the model and runs `--update-pins`.
  * Registry-instance theorems (`proofs/registry/*.smt2`, regenerated on every
    run, not committed). They are stated over the concrete chain-ID table that
    this run extracts from `src/chains.ts`, `src/chains.js`, `src/chains.zig`,
    and `src/chains.go`, after the registry audit has checked that all four
    tables and the merged `data/*.json` layers are identical.

Modes:
    run_smt_suite.py                 # check pins + drift, audit, solve everything
    run_smt_suite.py --check         # same; `--check` is the explicit CI spelling
    run_smt_suite.py --check-pins    # pins, proof-file drift and registry audit only (no solver)
    run_smt_suite.py --emit-only     # rewrite proofs/*.smt2 from the models
    run_smt_suite.py --update-pins   # re-pin modeled sources after review
    run_smt_suite.py --self-test     # prove the suite fails closed on mutations
    run_smt_suite.py --list

Replay any proof by hand:
    z3 verify/smt/proofs/zig_midpoint_usize_no_wrap.smt2

Dependencies: Python 3 standard library and `z3` on PATH.
"""

from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
PROOFS = HERE / "proofs"
VACUITY = PROOFS / "vacuity"
REGISTRY_PROOFS = PROOFS / "registry"
PINS_FILE = HERE / "model_pins.json"

GENERATE = "scripts/generate.ts"
CHAINLIST = "scripts/chainlist.ts"
CHAINS_TS = "src/chains.ts"
CHAINS_JS = "src/chains.js"
CHAINS_ZIG = "src/chains.zig"
CHAINS_GO = "src/chains.go"

MAX_SAFE = (1 << 53) - 1

# ---------------------------------------------------------------------------
# Source extraction (read-only)
# ---------------------------------------------------------------------------


@dataclasses.dataclass(frozen=True)
class SourceRef:
    """A production source span.

    `start` is a regular expression matched against whole lines; the span runs
    from the first matching line to the first later line matching `end`
    (inclusive unless `end_exclusive`).
    """

    path: str
    name: str
    start: str
    end: str
    end_exclusive: bool = False

    @property
    def key(self) -> str:
        return f"{self.path}::{self.name}"


_source_cache: Dict[str, str] = {}


def read_source(rel: str, repo: Path = REPO) -> str:
    key = str(repo / rel)
    if key not in _source_cache:
        _source_cache[key] = (repo / rel).read_text(encoding="utf-8")
    return _source_cache[key]


def extract_span(ref: SourceRef, text: Optional[str] = None) -> Tuple[int, str]:
    """Return (1-indexed first line, span text). Raises if the span is missing or ambiguous."""
    lines = (text if text is not None else read_source(ref.path)).split("\n")
    start_re, end_re = re.compile(ref.start), re.compile(ref.end)
    starts = [i for i, line in enumerate(lines) if start_re.search(line)]
    if len(starts) != 1:
        raise LookupError(f"{ref.key}: expected exactly one line matching /{ref.start}/, found {len(starts)}")
    first = starts[0]
    for j in range(first + 1, len(lines)):
        if end_re.search(lines[j]):
            last = j if ref.end_exclusive else j + 1
            return first + 1, "\n".join(lines[first:last])
    raise LookupError(f"{ref.key}: no line matching /{ref.end}/ after line {first + 1}")


def span_hash(ref: SourceRef, text: Optional[str] = None) -> str:
    _, body = extract_span(ref, text)
    normalized = "\n".join(line.rstrip() for line in body.split("\n")).strip()
    return hashlib.sha256(normalized.encode()).hexdigest()[:16]


# Lookup code as shipped in the generated sources.
ZIG_LOOKUP = SourceRef(CHAINS_ZIG, "getChainById", r"^pub fn getChainById\(", r"^\}$")
GO_LOOKUP = SourceRef(CHAINS_GO, "GetChainByID", r"^func GetChainByID\(", r"^\}$")
GO_INDEX = SourceRef(CHAINS_GO, "ChainByID", r"^var ChainByID = ", r"^\}\(\)$")
TS_LOOKUP = SourceRef(CHAINS_TS, "getChainById", r"^export function getChainById\(", r"^\}$")
JS_LOOKUP = SourceRef(CHAINS_JS, "getChainById", r"^export function getChainById\(", r"^\}$")
TS_INDEX = SourceRef(CHAINS_TS, "chainById", r"^export const chainById\b", r"^\);$")
# The emitters in the generator that produce that code.
GEN_ZIG_LOOKUP = SourceRef(GENERATE, "emit:zig:getChainById", r"^  // Generate lookup function$", r"^  return zig\.join", True)
GEN_GO_LOOKUP = SourceRef(GENERATE, "emit:go:GetChainByID", r"^  // Generate lookup function \(O\(log n\)", r"^  // Generate chain ID map$", True)
GEN_TS_LOOKUP = SourceRef(GENERATE, "emit:ts:getChainById", r"^  // Generate O\(1\) lookup function$", r"^  return ts\.join", True)
GEN_MERGE = SourceRef(GENERATE, "merge-and-sort", r"^  const byId = new Map\(", r"^  const \{ symbols, owners \} = ", True)
GEN_HTTP = SourceRef(GENERATE, "httpRpcs", r"^function httpRpcs\(", r"^\}$")
# Validators.
ASSERT_UINT = SourceRef(CHAINLIST, "assertUint", r"^function assertUint\($", r"^\}$")
VALIDATE_CHAIN = SourceRef(CHAINLIST, "validateChain", r"^export function validateChain\(", r"^\}$")
PARSE_SNAPSHOT = SourceRef(CHAINLIST, "parseSnapshot", r"^export function parseSnapshot\(", r"^\}$")
NORMALIZE_ETH = SourceRef(CHAINLIST, "normalizeEthereumListsEntry", r"^export function normalizeEthereumListsEntry\($", r"^\}$")

# Pinned although no theorem models them directly: they define the registry
# audit's notion of "the generated table" and the template-RPC boundary.
AUDIT_ONLY_PINS: List[SourceRef] = [GO_INDEX, TS_INDEX, GEN_HTTP, NORMALIZE_ETH]

# ---------------------------------------------------------------------------
# SMT-LIB2 helpers
# ---------------------------------------------------------------------------


def bv(value: int, width: int) -> str:
    assert 0 <= value < (1 << width), (value, width)
    if width % 4 == 0:
        return "#x" + format(value, f"0{width // 4}x")
    return "#b" + format(value, f"0{width}b")


def conj(terms: Sequence[str]) -> str:
    terms = [t for t in terms if t]
    if not terms:
        return "true"
    if len(terms) == 1:
        return terms[0]
    return "(and\n    " + "\n    ".join(terms) + ")"


@dataclasses.dataclass
class Theorem:
    name: str
    claim_doc: str
    sources: List[SourceRef]
    logic: str
    decls: List[str]
    hyps: List[str]
    claim: str
    registry_instance: bool = False
    timeout: int = 0

    def header(self, method: str) -> List[str]:
        out = [";; " + "=" * 74, f";; Theorem : {self.name}", ";; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)", ";; Claim   :"]
        out += [";;   " + line if line else ";;" for line in self.claim_doc.strip("\n").split("\n")]
        out += [f";; Method  : {method}"]
        if self.sources:
            out.append(";; Modeled source:")
        for ref in self.sources:
            _, body = extract_span(ref)
            out.append(f";; --- {ref.key}")
            out += [";;   | " + src_line.rstrip() for src_line in body.split("\n")]
        out.append(";; " + "=" * 74)
        return out

    def render(self) -> str:
        out = self.header("assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.")
        out += ["(set-info :smt-lib-version 2.6)", "(set-info :status unsat)", f"(set-logic {self.logic})"]
        out += self.decls
        out += [f"(assert {h})" for h in self.hyps]
        out += [f"(assert (not {self.claim}))", "(check-sat)", ""]
        return "\n".join(out)

    def render_vacuity(self) -> Optional[str]:
        if not self.hyps:
            return None
        out = self.header("assert the hypotheses ONLY. Expected `sat`: the hypotheses are jointly satisfiable, so the theorem is not vacuous.")
        out += ["(set-info :smt-lib-version 2.6)", "(set-info :status sat)", f"(set-logic {self.logic})"]
        out += self.decls
        out += [f"(assert {h})" for h in self.hyps]
        out += ["(check-sat)", ""]
        return "\n".join(out)


# ---------------------------------------------------------------------------
# Source-pinned theorems
# ---------------------------------------------------------------------------

U64 = "(_ BitVec 64)"
F64 = "(_ FloatingPoint 11 53)"

# IEEE-754 binary64 model of the JavaScript predicates used by the generator.
FP_DEFS = [
    f"(define-fun max_safe_bv () {U64} {bv(MAX_SAFE, 64)})",
    f"(define-fun max_safe () {F64} ((_ to_fp_unsigned 11 53) RNE max_safe_bv))",
    f"(define-fun fzero () {F64} ((_ to_fp_unsigned 11 53) RNE {bv(0, 64)}))",
    ";; Number.isSafeInteger(x): finite, integral, |x| <= 2^53 - 1",
    f"(define-fun is_safe_integer ((x {F64})) Bool",
    "  (and (not (fp.isNaN x)) (not (fp.isInfinite x))",
    "       (fp.eq (fp.roundToIntegral RTZ x) x)",
    "       (fp.leq (fp.abs x) max_safe)))",
    ";; the generated guard: !(!Number.isSafeInteger(chainId) || chainId <= 0)",
    f"(define-fun ts_guard ((x {F64})) Bool",
    "  (and (is_safe_integer x) (not (fp.leq x fzero))))",
    f"(define-fun to_u64 ((x {F64})) {U64} ((_ fp.to_ubv 64) RTZ x))",
    f"(define-fun of_u64 ((n {U64})) {F64} ((_ to_fp_unsigned 11 53) RNE n))",
]


def source_theorems() -> List[Theorem]:
    th: List[Theorem] = []

    mid_u = "(bvadd low (bvudiv (bvsub high low) #x0000000000000002))"
    th.append(Theorem(
        name="zig_midpoint_usize_no_wrap",
        claim_doc="""
For ALL 64-bit unsigned low < high (Zig `usize` on 64-bit targets), the midpoint
`middle = low + (high - low) / 2`:
  (1) does not wrap: the 65-bit sum equals the 64-bit result,
  (2) lies in the half-open window: low <= middle < high,
so `all_chains[middle]` is always in bounds while `high <= all_chains.len`.""",
        sources=[ZIG_LOOKUP, GEN_ZIG_LOOKUP],
        logic="QF_BV",
        decls=[f"(declare-const low {U64})", f"(declare-const high {U64})", f"(define-fun mid () {U64} {mid_u})"],
        hyps=["(bvult low high)"],
        claim=conj([
            "(= (bvadd ((_ zero_extend 1) low) ((_ zero_extend 1) (bvudiv (bvsub high low) #x0000000000000002))) ((_ zero_extend 1) mid))",
            "(bvule low mid)",
            "(bvult mid high)",
        ]),
    ))

    mid_s = "(bvadd low (bvsdiv (bvsub high low) #x0000000000000002))"
    th.append(Theorem(
        name="go_midpoint_int_no_overflow",
        claim_doc="""
For ALL 64-bit signed 0 <= low < high (Go `int` on 64-bit targets, where
`high <= len(AllChains) <= math.MaxInt`), `mid := low + (high-low)/2`:
  (1) `high - low` and the sum do not overflow: 65-bit signed arithmetic agrees,
  (2) 0 <= low <= mid < high,
so `AllChains[mid]` never panics with an index out of range.""",
        sources=[GO_LOOKUP, GEN_GO_LOOKUP],
        logic="QF_BV",
        decls=[f"(declare-const low {U64})", f"(declare-const high {U64})", f"(define-fun mid () {U64} {mid_s})"],
        hyps=["(bvsle #x0000000000000000 low)", "(bvslt low high)"],
        claim=conj([
            "(= (bvsub ((_ sign_extend 1) high) ((_ sign_extend 1) low)) ((_ sign_extend 1) (bvsub high low)))",
            "(= (bvadd ((_ sign_extend 1) low) ((_ sign_extend 1) (bvsdiv (bvsub high low) #x0000000000000002))) ((_ sign_extend 1) mid))",
            "(bvsle #x0000000000000000 mid)",
            "(bvsle low mid)",
            "(bvslt mid high)",
        ]),
    ))

    th.append(Theorem(
        name="zig_window_shrinks_and_halves",
        claim_doc="""
For ALL 64-bit unsigned low < high, with w = high - low and
middle = low + (high - low) / 2, both successor windows of the Zig loop
  `low = middle + 1`  (width w1 = high - (middle + 1))
  `high = middle`     (width w2 = middle - low)
satisfy: `middle + 1` does not wrap, w1 < w, w2 < w, w1 <= w / 2, w2 <= w / 2.
The loop therefore terminates, and the window at least halves on every probe.""",
        sources=[ZIG_LOOKUP, GEN_ZIG_LOOKUP],
        logic="QF_BV",
        decls=[
            f"(declare-const low {U64})", f"(declare-const high {U64})",
            f"(define-fun mid () {U64} {mid_u})",
            f"(define-fun w () {U64} (bvsub high low))",
            f"(define-fun w1 () {U64} (bvsub high (bvadd mid #x0000000000000001)))",
            f"(define-fun w2 () {U64} (bvsub mid low))",
        ],
        hyps=["(bvult low high)"],
        claim=conj([
            "(bvugt (bvadd mid #x0000000000000001) mid)",
            "(bvule (bvadd mid #x0000000000000001) high)",
            "(bvult w1 w)", "(bvult w2 w)",
            "(bvule w1 (bvlshr w #x0000000000000001))",
            "(bvule w2 (bvlshr w #x0000000000000001))",
        ]),
    ))

    th.append(Theorem(
        name="go_window_shrinks_and_halves",
        claim_doc="""
For ALL 64-bit signed 0 <= low < high, with w = high - low and
mid = low + (high-low)/2, both successor windows of the Go loop
  `low = mid + 1`  (width w1 = high - (mid + 1))
  `high = mid`     (width w2 = mid - low)
satisfy: `mid + 1` does not overflow, 0 <= w1 < w, 0 <= w2 < w, w1 <= w / 2,
w2 <= w / 2. The loop therefore terminates, and the window at least halves.""",
        sources=[GO_LOOKUP, GEN_GO_LOOKUP],
        logic="QF_BV",
        decls=[
            f"(declare-const low {U64})", f"(declare-const high {U64})",
            f"(define-fun mid () {U64} {mid_s})",
            f"(define-fun w () {U64} (bvsub high low))",
            f"(define-fun w1 () {U64} (bvsub high (bvadd mid #x0000000000000001)))",
            f"(define-fun w2 () {U64} (bvsub mid low))",
        ],
        hyps=["(bvsle #x0000000000000000 low)", "(bvslt low high)"],
        claim=conj([
            "(bvsgt (bvadd mid #x0000000000000001) mid)",
            "(bvsle (bvadd mid #x0000000000000001) high)",
            "(bvsle #x0000000000000000 w1)", "(bvslt w1 w)",
            "(bvsle #x0000000000000000 w2)", "(bvslt w2 w)",
            "(bvsle w1 (bvsdiv w #x0000000000000002))",
            "(bvsle w2 (bvsdiv w #x0000000000000002))",
        ]),
    ))

    th.append(Theorem(
        name="bsearch_probe_bound_inductive_step",
        claim_doc="""
For ALL 64-bit widths w and ALL k in [1, 63]: if w < 2^k then w / 2 < 2^(k-1).
With `*_window_shrinks_and_halves` (successor width <= w / 2) this is the
inductive step of the probe bound: a window narrower than 2^k is resolved in at
most k probes, for every target, in both the Zig and the Go loop.""",
        sources=[ZIG_LOOKUP, GO_LOOKUP],
        logic="QF_BV",
        decls=[f"(declare-const w {U64})", f"(declare-const k {U64})"],
        hyps=["(bvule #x0000000000000001 k)", "(bvule k #x000000000000003f)", "(bvult w (bvshl #x0000000000000001 k))"],
        claim="(bvult (bvlshr w #x0000000000000001) (bvshl #x0000000000000001 (bvsub k #x0000000000000001)))",
    ))

    th.append(Theorem(
        name="bsearch_step_keeps_target_in_window",
        claim_doc="""
Loop-invariant preservation for the shared Zig/Go loop body, over an
uninterpreted 64-bit table `id` and ALL low, high, target, k:
if the target sits at index k inside the window (low <= k < high,
id(k) = target) and the table is strictly increasing between k and the probed
index, then after one iteration
  - id(middle) == target  implies  k == middle (the returned record is the one),
  - id(middle) <  target  implies  middle + 1 <= k < high,
  - id(middle) >  target  implies  low <= k < middle.
So a registered chain ID is never discarded from the search window.""",
        sources=[ZIG_LOOKUP, GO_LOOKUP, GEN_ZIG_LOOKUP, GEN_GO_LOOKUP],
        logic="QF_UFBV",
        decls=[
            f"(declare-fun id ({U64}) {U64})",
            f"(declare-const low {U64})", f"(declare-const high {U64})",
            f"(declare-const k {U64})", f"(declare-const target {U64})",
            f"(define-fun mid () {U64} {mid_u})",
        ],
        hyps=[
            "(bvule low k)", "(bvult k high)", "(= (id k) target)",
            ";; strict monotonicity of the registry, instantiated at (k, middle)",
            "(=> (bvult k mid) (bvult (id k) (id mid)))",
            "(=> (bvult mid k) (bvult (id mid) (id k)))",
        ],
        claim=conj([
            "(=> (= (id mid) target) (= k mid))",
            "(=> (bvult (id mid) target) (and (bvule (bvadd mid #x0000000000000001) k) (bvult k high)))",
            "(=> (bvugt (id mid) target) (and (bvule low k) (bvult k mid)))",
        ]),
    ))
    th[-1].hyps = [h for h in th[-1].hyps if not h.startswith(";;")]

    th.append(Theorem(
        name="zig_go_index_arithmetic_parity",
        claim_doc="""
Cross-language parity of the index arithmetic. For ALL 0 <= low < high within
the Go `int` range (high <= 2^63 - 1), the Zig unsigned computation
  middle = low + (high - low) / 2      (`usize`, unsigned division)
and the Go signed computation
  mid := low + (high-low)/2            (`int`, truncating signed division)
produce bit-identical midpoints and bit-identical successor bounds
(`middle + 1` / `mid + 1`). Both loops therefore probe the same index sequence
for the same comparison outcomes.""",
        sources=[ZIG_LOOKUP, GO_LOOKUP],
        logic="QF_BV",
        decls=[
            f"(declare-const low {U64})", f"(declare-const high {U64})",
            f"(define-fun mid_zig () {U64} {mid_u})",
            f"(define-fun mid_go () {U64} {mid_s})",
        ],
        hyps=["(bvsle #x0000000000000000 low)", "(bvslt low high)"],
        claim=conj(["(= mid_zig mid_go)", "(= (bvadd mid_zig #x0000000000000001) (bvadd mid_go #x0000000000000001))"]),
    ))

    th.append(Theorem(
        name="ts_guard_denotes_one_validated_u64",
        claim_doc="""
For ALL IEEE-754 binary64 values x (every JavaScript `number`, including NaN,
infinities, negative zero, subnormals and fractions): if x passes the generated
guard `Number.isSafeInteger(x) && x > 0`, then n = trunc(x) as an unsigned
64-bit integer satisfies 1 <= n <= 2^53 - 1 and converts back to exactly x.
Every argument that reaches `chainById[chainId]` therefore denotes exactly one
`u64` chain ID in the validated range, the same key Zig and Go compare.""",
        sources=[TS_LOOKUP, JS_LOOKUP, GEN_TS_LOOKUP],
        logic="QF_FPBV",
        decls=FP_DEFS + [f"(declare-const x {F64})"],
        hyps=["(ts_guard x)"],
        claim=conj([
            "(bvule #x0000000000000001 (to_u64 x))",
            "(bvule (to_u64 x) max_safe_bv)",
            "(fp.eq (of_u64 (to_u64 x)) x)",
        ]),
    ))

    th.append(Theorem(
        name="validated_u64_roundtrips_through_float64",
        claim_doc="""
For ALL 64-bit unsigned n <= 2^53 - 1 (the range `assertUint` accepts for
`chainId` and `networkId`): converting n to binary64 is exact (round-toward-
positive and round-toward-negative agree), converting back yields n, and for
n >= 1 the result passes the generated TypeScript guard. Chain IDs are lossless
as JavaScript numbers, object keys, and Zig/Go `u64` literals.""",
        sources=[ASSERT_UINT, VALIDATE_CHAIN, TS_LOOKUP],
        logic="QF_FPBV",
        decls=FP_DEFS + [f"(declare-const n {U64})"],
        hyps=["(bvule n max_safe_bv)"],
        claim=conj([
            "(= ((_ to_fp_unsigned 11 53) RTP n) ((_ to_fp_unsigned 11 53) RTN n))",
            "(= (to_u64 (of_u64 n)) n)",
            "(=> (bvule #x0000000000000001 n) (ts_guard (of_u64 n)))",
        ]),
    ))

    th.append(Theorem(
        name="unsafe_u64_never_passes_ts_guard",
        claim_doc="""
For ALL 64-bit unsigned n > 2^53 - 1: the nearest binary64 value of n fails the
generated TypeScript guard. A `u64` chain ID outside the JavaScript safe range
can never resolve through TypeScript `getChainById`, matching Zig and Go, which
return null/nil because no registry ID exceeds 2^53 - 1.""",
        sources=[TS_LOOKUP, JS_LOOKUP, ASSERT_UINT],
        logic="QF_FPBV",
        decls=FP_DEFS + [f"(declare-const n {U64})"],
        hyps=["(bvugt n max_safe_bv)"],
        claim="(not (ts_guard (of_u64 n)))",
    ))

    th.append(Theorem(
        name="sort_comparator_matches_unsigned_order",
        claim_doc="""
For ALL binary64 a, b that are positive safe integers (validated chain IDs),
the generator's comparator `left.chainId - right.chainId` is negative, zero, or
positive exactly when a <, =, > b as unsigned 64-bit integers. The order
`Array.prototype.sort` establishes for `allChains` is therefore the order the
Zig `chain.chain_id < chain_id` and Go `AllChains[mid].ChainID < chainID`
comparisons assume.""",
        sources=[GEN_MERGE, ZIG_LOOKUP, GO_LOOKUP],
        logic="QF_FPBV",
        decls=FP_DEFS + [f"(declare-const a {F64})", f"(declare-const b {F64})", f"(define-fun d () {F64} (fp.sub RNE a b))"],
        hyps=["(ts_guard a)", "(ts_guard b)"],
        claim=conj([
            "(= (fp.lt d fzero) (bvult (to_u64 a) (to_u64 b)))",
            "(= (fp.isZero d) (= (to_u64 a) (to_u64 b)))",
            "(= (fp.gt d fzero) (bvugt (to_u64 a) (to_u64 b)))",
        ]),
        timeout=300,
    ))

    th.append(Theorem(
        name="parse_snapshot_order_matches_unsigned_order",
        claim_doc="""
For ALL binary64 prev, cur that are positive safe integers: `parseSnapshot`
accepts the pair (does not throw on `chainId <= previous`) exactly when
prev < cur as unsigned 64-bit integers. An accepted snapshot is strictly
increasing in the integer order the Zig and Go binary searches rely on.""",
        sources=[PARSE_SNAPSHOT],
        logic="QF_FPBV",
        decls=FP_DEFS + [f"(declare-const prev {F64})", f"(declare-const cur {F64})"],
        hyps=["(ts_guard prev)", "(ts_guard cur)"],
        claim="(= (not (fp.leq cur prev)) (bvult (to_u64 prev) (to_u64 cur)))",
    ))

    th.append(Theorem(
        name="validated_decimals_fit_u8",
        claim_doc="""
For ALL binary64 v: if v passes `assertUint(v, "nativeCurrency.decimals", 255)`
(a safe integer with 0 <= v <= 255), then v truncates to an 8-bit unsigned
integer that converts back to exactly v. Every validated `decimals` value fits
the Zig `decimals: u8` and Go `Decimals uint8` fields without truncation.""",
        sources=[ASSERT_UINT, VALIDATE_CHAIN],
        logic="QF_FPBV",
        decls=FP_DEFS + [
            f"(declare-const v {F64})",
            f"(define-fun f255 () {F64} ((_ to_fp_unsigned 11 53) RNE #x00000000000000ff))",
        ],
        hyps=["(is_safe_integer v)", "(not (fp.lt v fzero))", "(not (fp.gt v f255))"],
        claim=conj([
            "(bvule (to_u64 v) #x00000000000000ff)",
            "(fp.eq ((_ to_fp_unsigned 11 53) RNE ((_ fp.to_ubv 8) RTZ v)) v)",
        ]),
    ))

    return th


# ---------------------------------------------------------------------------
# Registry audit: the generated chain-ID tables of every language must agree
# ---------------------------------------------------------------------------


def _table_from_records(text: str, const_re: str, id_re: str, list_re: str, item_re: str, closing: str, label: str) -> List[int]:
    ids: Dict[str, int] = {}
    current: Optional[str] = None
    order: Optional[List[str]] = None
    const_p, id_p, list_p, item_p = (re.compile(p) for p in (const_re, id_re, list_re, item_re))
    for number, line in enumerate(text.split("\n"), 1):
        if order is not None:
            if line == closing:
                break
            m = item_p.fullmatch(line)
            if not m:
                raise LookupError(f"{label}:{number}: unrecognized registry entry or delimiter")
            order.append(m.group(1))
            continue
        if list_p.match(line):
            order = []
            continue
        m = const_p.match(line)
        if m:
            current = m.group(1)
            continue
        if current is not None and current not in ids:
            m = id_p.match(line)
            if m:
                ids[current] = int(m.group(1))
    else:
        if order is None:
            raise LookupError(f"{label}: registry array not found")
        raise LookupError(f"{label}: missing registry delimiter {closing!r}")
    missing = [name for name in order if name not in ids]
    if missing:
        raise LookupError(f"{label}: {len(missing)} registry entries without a chain ID, e.g. {missing[0]}")
    return [ids[name] for name in order]


def extract_tables(repo: Path = REPO) -> Dict[str, List[int]]:
    tables: Dict[str, List[int]] = {}
    tables[CHAINS_TS] = _table_from_records(
        read_source(CHAINS_TS, repo), r"^export const (\w+): Chain = \{$", r'^  "chainId": (\d+),?$',
        r"^export const allChains: Chain\[\] = \[$", r"^  (\w+),$", "];", CHAINS_TS)
    tables[CHAINS_JS] = _table_from_records(
        read_source(CHAINS_JS, repo), r"^export const (\w+) = \{$", r'^    "chainId": (\d+),?$',
        r"^export const allChains = \[$", r"^    (\w+),$", "];", CHAINS_JS)
    tables[CHAINS_ZIG] = _table_from_records(
        read_source(CHAINS_ZIG, repo), r"^pub const (\w+) = Chain\{$", r"^    \.chain_id = (\d+),$",
        r"^pub const all_chains = \[_\]Chain\{$", r"^    (\w+),$", "};", CHAINS_ZIG)
    tables[CHAINS_GO] = _table_from_records(
        read_source(CHAINS_GO, repo), r"^var (\w+) = Chain\{$", r"^\tChainID:\s+(\d+),$",
        r"^var AllChains = \[\]Chain\{$", r"^\t(\w+),$", "}", CHAINS_GO)
    merged: Dict[int, None] = {}
    for layer in ("data/compatibility.json", "data/ethereum-lists.json", "data/chainlist.json"):
        for chain in json.loads(read_source(layer, repo))["chains"]:
            merged[int(chain["chainId"])] = None
    tables["data/*.json (merged)"] = sorted(merged)
    return tables


def audit_registry(repo: Path = REPO) -> Tuple[List[int], List[str]]:
    """Return (the common ID table, errors)."""
    errors: List[str] = []
    try:
        tables = extract_tables(repo)
    except (LookupError, OSError, ValueError, KeyError) as exc:
        return [], [f"registry audit: {exc}"]
    reference_name = CHAINS_ZIG
    reference = tables[reference_name]
    for name, table in tables.items():
        if table != reference:
            first = next((i for i, (a, b) in enumerate(zip(table, reference)) if a != b), min(len(table), len(reference)))
            errors.append(f"registry audit: {name} ({len(table)} IDs) differs from {reference_name} ({len(reference)} IDs) at index {first}")
    if not reference:
        errors.append("registry audit: empty registry")
    if len(reference) >= 1 << 16:
        errors.append("registry audit: registry exceeds the 16-bit index width of the instance proofs")
    return reference, errors


# ---------------------------------------------------------------------------
# Registry-instance theorems over the concrete table
# ---------------------------------------------------------------------------

IDX = "(_ BitVec 16)"


def table_fun(ids: Sequence[int]) -> str:
    """`id(i)` as a binary trie over the bits of the 16-bit index, most significant
    bit first, so the bit-blasted table is a plain multiplexer. Indices at or past
    the end of the table map to all ones."""
    filler = "#xffffffffffffffff"

    def build(prefix: int, bit: int) -> str:
        # `prefix` holds the index bits above `bit`; the subtree spans 2^(bit+1) indices.
        lo = prefix << (bit + 1)
        if lo >= len(ids):
            return filler
        if bit < 0:
            return bv(ids[prefix], 64)
        zero = build(prefix << 1, bit - 1)
        one = build((prefix << 1) | 1, bit - 1)
        if zero == one:
            return zero
        return f"(ite (= ((_ extract {bit} {bit}) i) #b1) {one} {zero})"

    return f"(define-fun id ((i {IDX})) {U64}\n  {build(0, 15)})"


def probe_bound(n: int) -> int:
    k = 0
    while (1 << k) <= n:
        k += 1
    return k


def unrolled_search(n: int, steps: int) -> List[str]:
    """SSA unrolling of the shared loop: `steps` iterations over 16-bit indices."""
    out = [
        f"(declare-const target {U64})",
        f"(define-fun low0 () {IDX} {bv(0, 16)})",
        f"(define-fun high0 () {IDX} {bv(n, 16)})",
        "(define-fun found0 () Bool false)",
        f"(define-fun res0 () {IDX} {bv(0, 16)})",
    ]
    for s in range(steps):
        t = s + 1
        out += [
            f"(define-fun active{s} () Bool (and (not found{s}) (bvult low{s} high{s})))",
            f"(define-fun mid{s} () {IDX} (bvadd low{s} (bvudiv (bvsub high{s} low{s}) {bv(2, 16)})))",
            f"(declare-const v{s} {U64})",
            f"(assert (= v{s} (id mid{s})))",
            f"(declare-const low{t} {IDX})", f"(declare-const high{t} {IDX})",
            f"(declare-const found{t} Bool)", f"(declare-const res{t} {IDX})",
            f"(assert (= found{t} (or found{s} (and active{s} (= v{s} target)))))",
            f"(assert (= res{t} (ite (and active{s} (= v{s} target)) mid{s} res{s})))",
            f"(assert (= low{t} (ite (and active{s} (bvult v{s} target)) (bvadd mid{s} {bv(1, 16)}) low{s})))",
            f"(assert (= high{t} (ite (and active{s} (bvugt v{s} target)) mid{s} high{s})))",
        ]
    return out


def registry_theorems(ids: Sequence[int]) -> List[Theorem]:
    n = len(ids)
    k = probe_bound(n)
    table = table_fun(ids)
    digest = hashlib.sha256(",".join(map(str, ids)).encode()).hexdigest()[:16]
    scope = f"the {n} chain IDs extracted from src/chains.ts, src/chains.js, src/chains.zig and src/chains.go (table sha256/16 {digest})"
    th: List[Theorem] = []

    th.append(Theorem(
        name="registry_ids_strictly_increasing",
        claim_doc=f"""
Over {scope}: for ALL indices i with i + 1 < {n}, id(i) < id(i + 1).
This is the adjacent-pair form `ChainsFormal.ListStrictlySorted`; Lean lifts it
to pairwise ordering (`strictlySorted_toArray`) and to chain-ID uniqueness
(`strictlySorted_unique_ids`).""",
        sources=[], logic="QF_BV",
        decls=[table, f"(declare-const i {IDX})"],
        hyps=[f"(bvult i {bv(n - 1, 16)})"],
        claim=f"(bvult (id i) (id (bvadd i {bv(1, 16)})))",
        registry_instance=True,
    ))

    th.append(Theorem(
        name="registry_ids_positive_and_safe",
        claim_doc=f"""
Over {scope}: for ALL indices i < {n}, 1 <= id(i) <= 2^53 - 1.
These are the `AllPositive` and `AllSafe` hypotheses of the Lean parity theorem
`ChainsFormal.ts_eq_binarySearch`, discharged on the shipped table.""",
        sources=[], logic="QF_BV",
        decls=[table, f"(declare-const i {IDX})"],
        hyps=[f"(bvult i {bv(n, 16)})"],
        claim=f"(and (bvuge (id i) #x0000000000000001) (bvule (id i) {bv(MAX_SAFE, 64)}))",
        registry_instance=True,
    ))

    search = unrolled_search(n, k)
    th.append(Theorem(
        name="registry_bsearch_finds_every_member",
        claim_doc=f"""
Over {scope}: the shared Zig/Go loop, unrolled for {k} iterations
(the probe bound, since {n} < 2^{k}), finds every registered chain: for ALL
indices i < {n}, searching for id(i) returns index i within {k} probes.""",
        sources=[ZIG_LOOKUP, GO_LOOKUP], logic="QF_BV",
        decls=[table] + search + [f"(declare-const i {IDX})"],
        hyps=[f"(bvult i {bv(n, 16)})", "(= target (id i))"],
        claim=f"(and found{k} (= res{k} i))",
        registry_instance=True, timeout=600,
    ))

    th.append(Theorem(
        name="registry_bsearch_total_and_sound",
        claim_doc=f"""
Over {scope}: for ALL 64-bit targets, after {k} unrolled iterations of the
shared Zig/Go loop
  (1) the loop has exited: a record was returned or the window is empty,
  (2) a returned index is in range and holds exactly the target chain ID.
Lookup is total with at most {k} probes, and never returns a wrong chain.""",
        sources=[ZIG_LOOKUP, GO_LOOKUP], logic="QF_BV",
        decls=[table] + search,
        hyps=[],
        claim=conj([
            f"(or found{k} (not (bvult low{k} high{k})))",
            f"(=> found{k} (and (bvult res{k} {bv(n, 16)}) (= (id res{k}) target)))",
        ]),
        registry_instance=True, timeout=600,
    ))
    return th


# ---------------------------------------------------------------------------
# Pins and proof-file drift
# ---------------------------------------------------------------------------


def all_sources(theorems: Sequence[Theorem]) -> List[SourceRef]:
    seen: Dict[str, SourceRef] = {}
    for t in theorems:
        for ref in t.sources:
            seen.setdefault(ref.key, ref)
    for ref in AUDIT_ONLY_PINS:
        seen.setdefault(ref.key, ref)
    return [seen[k] for k in sorted(seen)]


def compute_pins(theorems: Sequence[Theorem]) -> Dict[str, str]:
    return {ref.key: span_hash(ref) for ref in all_sources(theorems)}


def compare_pins(current: Dict[str, str], pinned: Optional[Dict[str, str]]) -> List[str]:
    if pinned is None:
        return ["model_pins.json is missing; only --update-pins may create it"]
    errors: List[str] = []
    for key in sorted(current):
        if key not in pinned:
            errors.append(f"pin drift: {key} is modeled but not pinned")
        elif pinned[key] != current[key]:
            errors.append(f"pin drift: {key} changed (pinned {pinned[key]}, now {current[key]}); re-review the SMT model, then --update-pins")
    for key in sorted(pinned):
        if key not in current:
            errors.append(f"pin drift: stale pin {key} (no longer modeled)")
    return errors


def load_pins(path: Path = PINS_FILE) -> Optional[Dict[str, str]]:
    if not path.exists():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in data.items()):
        raise ValueError("model_pins.json must map `path::name` to a hash string")
    return data


def expected_files(theorems: Sequence[Theorem]) -> Dict[Path, str]:
    files: Dict[Path, str] = {}
    for t in theorems:
        base = REGISTRY_PROOFS if t.registry_instance else PROOFS
        files[base / f"{t.name}.smt2"] = t.render()
        vac = t.render_vacuity()
        if vac is not None:
            files[(base / "vacuity" if t.registry_instance else VACUITY) / f"{t.name}.smt2"] = vac
    return files


def proof_drift(files: Dict[Path, str]) -> List[str]:
    """Committed (source-pinned) proof files must match what the models generate."""
    errors: List[str] = []
    committed = {p: text for p, text in files.items() if REGISTRY_PROOFS not in p.parents}
    for path, text in sorted(committed.items()):
        rel = path.relative_to(REPO)
        if not path.exists():
            errors.append(f"proof drift: {rel} is missing; run --emit-only")
        elif path.read_text(encoding="utf-8") != text:
            errors.append(f"proof drift: {rel} differs from the generated model; run --emit-only")
    for directory in (PROOFS, VACUITY):
        if directory.is_dir():
            for path in sorted(directory.glob("*.smt2")):
                if path not in committed:
                    errors.append(f"proof drift: stale file {path.relative_to(REPO)}")
    return errors


def write_files(files: Dict[Path, str], only_registry: bool) -> None:
    for path, text in files.items():
        is_registry = REGISTRY_PROOFS in path.parents
        if only_registry and not is_registry:
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


# ---------------------------------------------------------------------------
# Solving
# ---------------------------------------------------------------------------


@dataclasses.dataclass
class Outcome:
    name: str
    kind: str  # "proof" or "vacuity"
    expected: str
    got: str
    seconds: float

    @property
    def ok(self) -> bool:
        return self.got == self.expected


def run_z3(path: Path, timeout: int) -> Tuple[str, float]:
    started = time.monotonic()
    try:
        proc = subprocess.run(["z3", f"-T:{timeout}", str(path)], capture_output=True, text=True, timeout=timeout + 30)
        answer = proc.stdout.strip()
        if proc.returncode != 0 or proc.stderr.strip() or answer not in ("sat", "unsat"):
            answer = f"exit {proc.returncode}, stdout={proc.stdout[:200]!r}, stderr={proc.stderr[:200]!r}"
    except subprocess.TimeoutExpired:
        answer = "timeout"
    except (OSError, UnicodeError) as exc:
        answer = f"solver error: {exc}"
    if answer not in ("sat", "unsat"):
        answer = f"inconclusive ({answer})"
    return answer, time.monotonic() - started


def solve(theorems: Sequence[Theorem], files: Dict[Path, str], timeout: int, vacuity: bool, tmp: Optional[Path] = None) -> List[Outcome]:
    outcomes: List[Outcome] = []
    for t in theorems:
        base = REGISTRY_PROOFS if t.registry_instance else PROOFS
        vac_base = base / "vacuity" if t.registry_instance else VACUITY
        jobs = [("proof", base / f"{t.name}.smt2", "unsat")]
        if vacuity and t.hyps:
            jobs.append(("vacuity", vac_base / f"{t.name}.smt2", "sat"))
        for kind, path, expected in jobs:
            target = path
            if tmp is not None:
                target = tmp / f"{kind}-{t.name}.smt2"
                # Mutants intentionally contradict the original :status.
                # Avoid a solver diagnostic for that metadata mismatch.
                query = re.sub(r"^\(set-info :status (?:un)?sat\)\n", "", files[path], flags=re.M)
                target.write_text(query, encoding="utf-8")
            got, seconds = run_z3(target, max(timeout, t.timeout))
            outcomes.append(Outcome(t.name, kind, expected, got, seconds))
    return outcomes


# ---------------------------------------------------------------------------
# Self-test: the suite must fail closed
# ---------------------------------------------------------------------------


def self_test() -> int:
    failures: List[str] = []

    def expect(condition: bool, label: str) -> None:
        print(f"  {'ok  ' if condition else 'FAIL'} {label}")
        if not condition:
            failures.append(label)

    theorems = source_theorems()
    current = compute_pins(theorems)
    expect(compare_pins(current, dict(current)) == [], "identical pins pass")
    expect(any("missing" in e for e in compare_pins(current, None)), "missing pin file fails")
    first = sorted(current)[0]
    mutated = dict(current)
    mutated[first] = "0" * 16
    expect(any("changed" in e and first in e for e in compare_pins(current, mutated)), "mutated pin hash fails")
    dropped = {k: v for k, v in current.items() if k != first}
    expect(any("not pinned" in e for e in compare_pins(current, dropped)), "unpinned modeled source fails")
    stale = dict(current)
    stale["scripts/removed.ts::gone"] = "f" * 16
    expect(any("stale pin" in e for e in compare_pins(current, stale)), "stale pin fails")

    zig_source = read_source(CHAINS_ZIG)
    buggy = zig_source.replace("const middle = low + (high - low) / 2;", "const middle = (low + high) / 2;")
    expect(buggy != zig_source, "source mutation applies to src/chains.zig")
    expect(span_hash(ZIG_LOOKUP, buggy) != span_hash(ZIG_LOOKUP), "source drift in getChainById changes its pin hash")
    spaced = zig_source.replace("    return null;\n}", "    return null;   \n}")
    expect(span_hash(ZIG_LOOKUP, spaced) == span_hash(ZIG_LOOKUP), "trailing whitespace does not change a pin hash")
    try:
        extract_span(SourceRef(CHAINS_ZIG, "missing", r"^pub fn doesNotExist\(", r"^\}$"))
        expect(False, "missing source span raises")
    except LookupError:
        expect(True, "missing source span raises")

    ids, audit_errors = audit_registry()
    expect(audit_errors == [] and len(ids) > 0, "registry audit passes on the shipped tables")
    for status, stdout, stderr, expected in [
        (0, "sat\n", "", "sat"), (0, "unsat\n", "", "unsat"),
        (1, "unsat\n", "", None), (0, "sat\n(error)\n", "", None),
        (0, "", "", None), (0, "unsat\n", "warning", None),
        (0, "unsat\nsat\n", "", None), (0, "unknown\n", "", None),
    ]:
        result = SimpleNamespace(returncode=status, stdout=stdout, stderr=stderr)
        with patch.object(subprocess, "run", return_value=result):
            got, _ = run_z3(Path("fixture.smt2"), 1)
        expect(got == expected if expected else got.startswith("inconclusive"),
               f"solver response {status}, {stdout!r}, {stderr!r}")

    ts_source = read_source(CHAINS_TS)
    before, closing, after = ts_source.rpartition("\n];")
    expect(bool(closing), "TypeScript registry terminator found")
    for suffix in ("\n  extra, // trailing comment\n];" + after, "\n};" + after, ""):
        with patch.dict(_source_cache, {str(REPO / CHAINS_TS): before + suffix}):
            _, errors = audit_registry()
        expect(any(CHAINS_TS in e for e in errors), "registry audit rejects malformed or truncated array")
    shifted = ts_source.replace('  "rpc": [', '  "rpc": [\n    "https://fixture.example",', 1)
    guard = next(t for t in theorems if TS_LOOKUP in t.sources)
    original = guard.render()
    with patch.dict(_source_cache, {str(REPO / CHAINS_TS): shifted}):
        expect(shifted != ts_source and guard.render() == original, "data-only line shift preserves proof bytes")

    if shutil.which("z3") is None:
        expect(False, "z3 is on PATH")
    else:
        with tempfile.TemporaryDirectory(prefix="chains-smt-selftest-") as scratch:
            tmp = Path(scratch)
            # The classic overflowing midpoint must be refuted (sat), and a refuted
            # theorem must be reported as a failure.
            good = next(t for t in theorems if t.name == "zig_midpoint_usize_no_wrap")
            bad = dataclasses.replace(
                good, name="mutant_overflowing_midpoint", sources=[],
                decls=[d.replace("(bvadd low (bvudiv (bvsub high low) #x0000000000000002))", "(bvudiv (bvadd low high) #x0000000000000002)") for d in good.decls])
            outcome = solve([bad], expected_files([bad]), 60, False, tmp)[0]
            expect(outcome.got == "sat" and not outcome.ok, "mutant `(low + high) / 2` midpoint is refuted and reported as failure")
            # A contradictory hypothesis set must fail the vacuity check.
            vacuous = dataclasses.replace(good, name="mutant_vacuous", sources=[], hyps=["(bvult low high)", "(bvult high low)"])
            outcomes = solve([vacuous], expected_files([vacuous]), 60, True, tmp)
            vac = next(o for o in outcomes if o.kind == "vacuity")
            expect(vac.got == "unsat" and not vac.ok, "contradictory hypotheses fail the vacuity check")
            # A duplicated chain ID in the table must be refuted.
            if len(ids) > 2:
                dup = list(ids)
                dup[1] = dup[0]
                broken = next(t for t in registry_theorems(dup) if t.name == "registry_ids_strictly_increasing")
                outcome = solve([broken], expected_files([broken]), 120, False, tmp)[0]
                expect(outcome.got == "sat" and not outcome.ok, "duplicate chain ID in the table is refuted and reported as failure")
                # An unsorted table must break the unrolled search.
                swapped = list(ids)
                swapped[0], swapped[1] = swapped[1], swapped[0]
                broken = next(t for t in registry_theorems(swapped) if t.name == "registry_bsearch_finds_every_member")
                outcome = solve([broken], expected_files([broken]), 600, False, tmp)[0]
                expect(outcome.got == "sat" and not outcome.ok, "out-of-order table breaks the unrolled search and is reported as failure")
            # Garbage input is inconclusive, never a pass.
            junk = tmp / "junk.smt2"
            junk.write_text("(check-sat-what)\n", encoding="utf-8")
            got, _ = run_z3(junk, 10)
            expect(got not in ("sat", "unsat"), "solver error is inconclusive, never a pass")

    print(f"self-test: {'PASS' if not failures else 'FAIL'} ({len(failures)} failure(s))")
    return 1 if failures else 0


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="explicit CI mode: never rewrite committed files (the default behavior)")
    ap.add_argument("--check-pins", action="store_true", help="verify pins, committed proof files and the registry audit without a solver")
    ap.add_argument("--emit-only", action="store_true", help="rewrite proofs/*.smt2 from the models without solving")
    ap.add_argument("--update-pins", action="store_true", help="re-pin modeled sources after reviewing the models")
    ap.add_argument("--self-test", action="store_true", help="prove the suite fails closed on mutated pins, sources, theorems and tables")
    ap.add_argument("--only", default="", help="regex; solve only matching theorems")
    ap.add_argument("--timeout", type=int, default=120, help="per-query solver timeout in seconds")
    ap.add_argument("--no-vacuity", action="store_true", help="skip hypothesis consistency checks")
    ap.add_argument("--list", action="store_true", help="list theorems and exit")
    args = ap.parse_args()

    if args.self_test:
        return self_test()

    theorems = source_theorems()
    errors: List[str] = []

    try:
        current = compute_pins(theorems)
    except LookupError as exc:
        print(f"FAIL: {exc}")
        return 1

    if args.update_pins:
        PINS_FILE.write_text(json.dumps(current, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"pinned {len(current)} source spans in {PINS_FILE.relative_to(REPO)}")
    errors += compare_pins(current, load_pins())

    ids, audit_errors = audit_registry()
    errors += audit_errors
    instance = registry_theorems(ids) if ids and not audit_errors else []
    everything = theorems + instance

    if args.list:
        for t in everything:
            print(f"{'registry' if t.registry_instance else 'pinned  '}  {t.name}")
        return 0

    files = expected_files(everything)
    if args.emit_only or args.update_pins:
        write_files(files, only_registry=False)
        print(f"wrote {len(files)} .smt2 files")
        if args.emit_only:
            return 0
    else:
        write_files(files, only_registry=True)
    errors += proof_drift(files)

    print(f"pins: {len(current)} source spans; registry audit: {len(ids)} chain IDs identical across "
          f"src/chains.ts, src/chains.js, src/chains.zig, src/chains.go and data/*.json" if not audit_errors else "registry audit FAILED")
    if errors:
        for e in errors:
            print(f"FAIL: {e}")
        print(f"\n{len(errors)} drift error(s); refusing to report success")
        return 1
    if args.check_pins:
        print(f"OK: {len(current)} pins, {sum(1 for p in files if REGISTRY_PROOFS not in p.parents)} committed proof files, registry audit clean (solver not invoked)")
        return 0

    if shutil.which("z3") is None:
        print("FAIL: z3 not found on PATH")
        return 1
    selected = [t for t in everything if re.search(args.only, t.name)] if args.only else everything
    if not selected:
        print("FAIL: no theorem matches --only")
        return 1
    outcomes = solve(selected, files, args.timeout, not args.no_vacuity)
    for o in outcomes:
        print(f"  {'ok  ' if o.ok else 'FAIL'} {o.kind:<8} {o.name:<46} {o.got:<8} {o.seconds:6.2f}s")
    bad = [o for o in outcomes if not o.ok]
    proofs = [o for o in outcomes if o.kind == "proof"]
    vacs = [o for o in outcomes if o.kind == "vacuity"]
    pinned_proofs = sum(1 for t in selected if not t.registry_instance)
    print(f"\n{len(proofs)} theorems ({pinned_proofs} source-pinned, {len(proofs) - pinned_proofs} registry-instance), "
          f"{len(vacs)} vacuity checks, {len(current)} source pins, {len(ids)} chain IDs audited, "
          f"{sum(o.seconds for o in outcomes):.1f}s solver time")
    if bad:
        print(f"FAIL: {len(bad)} quer{'y' if len(bad) == 1 else 'ies'} did not return the expected answer")
        return 1
    if args.no_vacuity:
        print("OK: every selected theorem is unsat (hypothesis sets not checked)")
    else:
        print("OK: every theorem is unsat and every hypothesis set is sat")
    return 0


if __name__ == "__main__":
    sys.exit(main())
