;; ==========================================================================
;; Theorem : ts_guard_denotes_one_validated_u64
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL IEEE-754 binary64 values x (every JavaScript `number`, including NaN,
;;   infinities, negative zero, subnormals and fractions): if x passes the generated
;;   guard `Number.isSafeInteger(x) && x > 0`, then n = trunc(x) as an unsigned
;;   64-bit integer satisfies 1 <= n <= 2^53 - 1 and converts back to exactly x.
;;   Every argument that reaches `chainById[chainId]` therefore denotes exactly one
;;   `u64` chain ID in the validated range, the same key Zig and Go compare.
;; Method  : assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.
;; Modeled source:
;; --- src/chains.ts:103047 (getChainById)
;;   | export function getChainById(chainId: number): Chain | undefined {
;;   |   if (!Number.isSafeInteger(chainId) || chainId <= 0) return undefined;
;;   |   return chainById[chainId];
;;   | }
;; --- src/chains.js:99751 (getChainById)
;;   | export function getChainById(chainId) {
;;   |     if (!Number.isSafeInteger(chainId) || chainId <= 0)
;;   |         return undefined;
;;   |     return chainById[chainId];
;;   | }
;; --- scripts/generate.ts:279 (emit:ts:getChainById)
;;   |   // Generate O(1) lookup function
;;   |   ts.push("export function getChainById(chainId: number): Chain | undefined {");
;;   |   ts.push(
;;   |     "  if (!Number.isSafeInteger(chainId) || chainId <= 0) return undefined;",
;;   |   );
;;   |   ts.push("  return chainById[chainId];");
;;   |   ts.push("}");
;;   | 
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
(declare-const x (_ FloatingPoint 11 53))
(assert (ts_guard x))
(assert (not (and
    (bvule #x0000000000000001 (to_u64 x))
    (bvule (to_u64 x) max_safe_bv)
    (fp.eq (of_u64 (to_u64 x)) x))))
(check-sat)
