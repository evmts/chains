;; ==========================================================================
;; Theorem : sort_comparator_matches_unsigned_order
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL binary64 a, b that are positive safe integers (validated chain IDs),
;;   the generator's comparator `left.chainId - right.chainId` is negative, zero, or
;;   positive exactly when a <, =, > b as unsigned 64-bit integers. The order
;;   `Array.prototype.sort` establishes for `allChains` is therefore the order the
;;   Zig `chain.chain_id < chain_id` and Go `AllChains[mid].ChainID < chainID`
;;   comparisons assume.
;; Method  : assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.
;; Modeled source:
;; --- scripts/generate.ts:21 (merge-and-sort)
;;   | const byId = new Map(legacy.chains.map((chain) => [chain.chainId, chain]));
;;   | for (const chain of ethereumLists.chains) byId.set(chain.chainId, chain);
;;   | for (const chain of snapshot.chains) byId.set(chain.chainId, chain);
;;   | const chains = Array.from(byId.values()).sort(
;;   |   (left, right) => left.chainId - right.chainId,
;;   | );
;;   | assertNoTemplateRpcs(chains);
;; --- src/chains.zig:92262 (getChainById)
;;   | pub fn getChainById(chain_id: u64) ?Chain {
;;   |     var low: usize = 0;
;;   |     var high: usize = all_chains.len;
;;   |     while (low < high) {
;;   |         const middle = low + (high - low) / 2;
;;   |         const chain = all_chains[middle];
;;   |         if (chain.chain_id == chain_id) return chain;
;;   |         if (chain.chain_id < chain_id) {
;;   |             low = middle + 1;
;;   |         } else {
;;   |             high = middle;
;;   |         }
;;   |     }
;;   |     return null;
;;   | }
;; --- src/chains.go:82520 (GetChainByID)
;;   | func GetChainByID(chainID uint64) *Chain {
;;   | 	low, high := 0, len(AllChains)
;;   | 	for low < high {
;;   | 		mid := low + (high-low)/2
;;   | 		if AllChains[mid].ChainID == chainID {
;;   | 			return &AllChains[mid]
;;   | 		}
;;   | 		if AllChains[mid].ChainID < chainID {
;;   | 			low = mid + 1
;;   | 		} else {
;;   | 			high = mid
;;   | 		}
;;   | 	}
;;   | 	return nil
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
(declare-const a (_ FloatingPoint 11 53))
(declare-const b (_ FloatingPoint 11 53))
(define-fun d () (_ FloatingPoint 11 53) (fp.sub RNE a b))
(assert (ts_guard a))
(assert (ts_guard b))
(assert (not (and
    (= (fp.lt d fzero) (bvult (to_u64 a) (to_u64 b)))
    (= (fp.isZero d) (= (to_u64 a) (to_u64 b)))
    (= (fp.gt d fzero) (bvugt (to_u64 a) (to_u64 b))))))
(check-sat)
