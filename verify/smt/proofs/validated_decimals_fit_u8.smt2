;; ==========================================================================
;; Theorem : validated_decimals_fit_u8
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL binary64 v: if v passes `assertUint(v, "nativeCurrency.decimals", 255)`
;;   (a safe integer with 0 <= v <= 255), then v truncates to an 8-bit unsigned
;;   integer that converts back to exactly v. Every validated `decimals` value fits
;;   the Zig `decimals: u8` and Go `Decimals uint8` fields without truncation.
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
(declare-const v (_ FloatingPoint 11 53))
(define-fun f255 () (_ FloatingPoint 11 53) ((_ to_fp_unsigned 11 53) RNE #x00000000000000ff))
(assert (is_safe_integer v))
(assert (not (fp.lt v fzero)))
(assert (not (fp.gt v f255)))
(assert (not (and
    (bvule (to_u64 v) #x00000000000000ff)
    (fp.eq ((_ to_fp_unsigned 11 53) RNE ((_ fp.to_ubv 8) RTZ v)) v))))
(check-sat)
