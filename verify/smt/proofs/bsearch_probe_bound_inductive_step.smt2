;; ==========================================================================
;; Theorem : bsearch_probe_bound_inductive_step
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit widths w and ALL k in [1, 63]: if w < 2^k then w / 2 < 2^(k-1).
;;   With `*_window_shrinks_and_halves` (successor width <= w / 2) this is the
;;   inductive step of the probe bound: a window narrower than 2^k is resolved in at
;;   most k probes, for every target, in both the Zig and the Go loop.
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
(declare-const w (_ BitVec 64))
(declare-const k (_ BitVec 64))
(assert (bvule #x0000000000000001 k))
(assert (bvule k #x000000000000003f))
(assert (bvult w (bvshl #x0000000000000001 k)))
(assert (not (bvult (bvlshr w #x0000000000000001) (bvshl #x0000000000000001 (bvsub k #x0000000000000001)))))
(check-sat)
