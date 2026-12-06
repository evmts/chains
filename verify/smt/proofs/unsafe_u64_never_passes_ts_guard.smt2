;; ==========================================================================
;; Theorem : unsafe_u64_never_passes_ts_guard
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit unsigned n > 2^53 - 1: the nearest binary64 value of n fails the
;;   generated TypeScript guard. A `u64` chain ID outside the JavaScript safe range
;;   can never resolve through TypeScript `getChainById`, matching Zig and Go, which
;;   return null/nil because no registry ID exceeds 2^53 - 1.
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
;; --- scripts/chainlist.ts:45 (assertUint)
;;   | function assertUint(
;;   |   value: unknown,
;;   |   field: string,
;;   |   max = Number.MAX_SAFE_INTEGER,
;;   | ): asserts value is number {
;;   |   if (
;;   |     typeof value !== "number" ||
;;   |     !Number.isSafeInteger(value) ||
;;   |     value < 0 ||
;;   |     value > max
;;   |   ) {
;;   |     throw new Error(`Expected an unsigned integer for ${field}`);
;;   |   }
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
(declare-const n (_ BitVec 64))
(assert (bvugt n max_safe_bv))
(assert (not (not (ts_guard (of_u64 n)))))
(check-sat)
