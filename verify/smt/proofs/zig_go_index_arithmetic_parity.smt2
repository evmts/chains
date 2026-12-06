;; ==========================================================================
;; Theorem : zig_go_index_arithmetic_parity
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   Cross-language parity of the index arithmetic. For ALL 0 <= low < high within
;;   the Go `int` range (high <= 2^63 - 1), the Zig unsigned computation
;;     middle = low + (high - low) / 2      (`usize`, unsigned division)
;;   and the Go signed computation
;;     mid := low + (high-low)/2            (`int`, truncating signed division)
;;   produce bit-identical midpoints and bit-identical successor bounds
;;   (`middle + 1` / `mid + 1`). Both loops therefore probe the same index sequence
;;   for the same comparison outcomes.
;; Method  : assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.
;; Modeled source:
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
(set-logic QF_BV)
(declare-const low (_ BitVec 64))
(declare-const high (_ BitVec 64))
(define-fun mid_zig () (_ BitVec 64) (bvadd low (bvudiv (bvsub high low) #x0000000000000002)))
(define-fun mid_go () (_ BitVec 64) (bvadd low (bvsdiv (bvsub high low) #x0000000000000002)))
(assert (bvsle #x0000000000000000 low))
(assert (bvslt low high))
(assert (not (and
    (= mid_zig mid_go)
    (= (bvadd mid_zig #x0000000000000001) (bvadd mid_go #x0000000000000001)))))
(check-sat)
