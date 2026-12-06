;; ==========================================================================
;; Theorem : validated_u64_roundtrips_through_float64
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit unsigned n <= 2^53 - 1 (the range `assertUint` accepts for
;;   `chainId` and `networkId`): converting n to binary64 is exact (round-toward-
;;   positive and round-toward-negative agree), converting back yields n, and for
;;   n >= 1 the result passes the generated TypeScript guard. Chain IDs are lossless
;;   as JavaScript numbers, object keys, and Zig/Go `u64` literals.
;; Method  : assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.
;; Modeled source:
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
;; --- scripts/chainlist.ts:60 (validateChain)
;;   | export function validateChain(value: unknown): ChainData {
;;   |   const chain = record(value);
;;   |   assertString(chain.name, "name");
;;   |   assertString(chain.chain, "chain");
;;   |   assertString(chain.shortName, "shortName");
;;   |   assertUint(chain.chainId, "chainId");
;;   |   if (chain.chainId === 0) throw new Error("Expected a positive chainId");
;;   |   if (chain.networkId !== undefined) assertUint(chain.networkId, "networkId");
;;   |   if (chain.infoURL !== undefined) assertString(chain.infoURL, "infoURL");
;;   |   if (
;;   |     !Array.isArray(chain.rpc) ||
;;   |     chain.rpc.some((rpc) => typeof rpc !== "string")
;;   |   ) {
;;   |     throw new Error("Expected an array of RPC URLs");
;;   |   }
;;   |   const currency = record(chain.nativeCurrency);
;;   |   assertString(currency.name, "nativeCurrency.name");
;;   |   assertString(currency.symbol, "nativeCurrency.symbol");
;;   |   assertUint(currency.decimals, "nativeCurrency.decimals", 255);
;;   |   if (chain.explorers !== undefined) {
;;   |     if (!Array.isArray(chain.explorers))
;;   |       throw new Error("Expected an array of explorers");
;;   |     for (const item of chain.explorers) {
;;   |       const explorer = record(item);
;;   |       assertString(explorer.name, "explorer.name");
;;   |       assertString(explorer.url, "explorer.url");
;;   |       if (explorer.standard !== undefined)
;;   |         assertString(explorer.standard, "explorer.standard");
;;   |     }
;;   |   }
;;   |   return chain as ChainData;
;;   | }
;; --- src/chains.ts:103047 (getChainById)
;;   | export function getChainById(chainId: number): Chain | undefined {
;;   |   if (!Number.isSafeInteger(chainId) || chainId <= 0) return undefined;
;;   |   return chainById[chainId];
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
(assert (bvule n max_safe_bv))
(assert (not (and
    (= ((_ to_fp_unsigned 11 53) RTP n) ((_ to_fp_unsigned 11 53) RTN n))
    (= (to_u64 (of_u64 n)) n)
    (=> (bvule #x0000000000000001 n) (ts_guard (of_u64 n))))))
(check-sat)
