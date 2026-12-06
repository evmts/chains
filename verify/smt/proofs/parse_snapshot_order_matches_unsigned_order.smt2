;; ==========================================================================
;; Theorem : parse_snapshot_order_matches_unsigned_order
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL binary64 prev, cur that are positive safe integers: `parseSnapshot`
;;   accepts the pair (does not throw on `chainId <= previous`) exactly when
;;   prev < cur as unsigned 64-bit integers. An accepted snapshot is strictly
;;   increasing in the integer order the Zig and Go binary searches rely on.
;; Method  : assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.
;; Modeled source:
;; --- scripts/chainlist.ts:93 (parseSnapshot)
;;   | export function parseSnapshot(value: unknown): ChainlistSnapshot {
;;   |   const snapshot = record(value);
;;   |   assertString(snapshot.revision, "revision");
;;   |   if (!/^[a-f0-9]{40}$/.test(snapshot.revision))
;;   |     throw new Error("Expected a full upstream commit SHA");
;;   |   if (!Array.isArray(snapshot.chains) || snapshot.chains.length === 0)
;;   |     throw new Error("Empty chainlist");
;;   |   const chains = snapshot.chains.map(validateChain);
;;   |   let previous = -1;
;;   |   for (const { chainId } of chains) {
;;   |     if (chainId <= previous)
;;   |       throw new Error(`Duplicate or out-of-order chain ID ${chainId}`);
;;   |     previous = chainId;
;;   |   }
;;   |   return { revision: snapshot.revision, chains };
;;   | }
;; ==========================================================================
(set-info :smt-lib-version 2.6)
(set-info :status unsat)
(set-logic QF_FPBV)
(define-fun max_safe_bv () (_ BitVec 64) #x001fffffffffffff)
(define-fun max_safe () (_ FloatingPoint 11 53) ((_ to_fp_unsigned 11 53) RNE max_safe_bv))
(define-fun fzero () (_ FloatingPoint 11 53) ((_ to_fp_unsigned 11 53) RNE #x0000000000000000))
;; Number.isSafeInteger(x): finite, integral, |x| <= 2^53 - 1
(define-fun is_safe_integer ((x (_ FloatingPoint 11 53))) Bool
  (and (not (fp.isNaN x)) (not (fp.isInfinite x))
       (fp.eq (fp.roundToIntegral RTZ x) x)
       (fp.leq (fp.abs x) max_safe)))
;; the generated guard: !(!Number.isSafeInteger(chainId) || chainId <= 0)
(define-fun ts_guard ((x (_ FloatingPoint 11 53))) Bool
  (and (is_safe_integer x) (not (fp.leq x fzero))))
(define-fun to_u64 ((x (_ FloatingPoint 11 53))) (_ BitVec 64) ((_ fp.to_ubv 64) RTZ x))
(define-fun of_u64 ((n (_ BitVec 64))) (_ FloatingPoint 11 53) ((_ to_fp_unsigned 11 53) RNE n))
(declare-const prev (_ FloatingPoint 11 53))
(declare-const cur (_ FloatingPoint 11 53))
(assert (ts_guard prev))
(assert (ts_guard cur))
(assert (not (= (not (fp.leq cur prev)) (bvult (to_u64 prev) (to_u64 cur)))))
(check-sat)
