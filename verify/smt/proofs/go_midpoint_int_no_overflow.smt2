;; ==========================================================================
;; Theorem : go_midpoint_int_no_overflow
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit signed 0 <= low < high (Go `int` on 64-bit targets, where
;;   `high <= len(AllChains) <= math.MaxInt`), `mid := low + (high-low)/2`:
;;     (1) `high - low` and the sum do not overflow: 65-bit signed arithmetic agrees,
;;     (2) 0 <= low <= mid < high,
;;   so `AllChains[mid]` never panics with an index out of range.
;; Method  : assert hypotheses and NOT(claim). Expected `unsat`: no counterexample exists over the whole input space.
;; Modeled source:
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
;; --- scripts/generate.ts:480 (emit:go:GetChainByID)
;;   |   // Generate lookup function (O(log n) binary search on strictly sorted AllChains)
;;   |   go.push("// GetChainByID returns a chain by its chain ID");
;;   |   go.push("func GetChainByID(chainID uint64) *Chain {");
;;   |   go.push("\tlow, high := 0, len(AllChains)");
;;   |   go.push("\tfor low < high {");
;;   |   go.push("\t\tmid := low + (high-low)/2");
;;   |   go.push("\t\tif AllChains[mid].ChainID == chainID {");
;;   |   go.push("\t\t\treturn &AllChains[mid]");
;;   |   go.push("\t\t}");
;;   |   go.push("\t\tif AllChains[mid].ChainID < chainID {");
;;   |   go.push("\t\t\tlow = mid + 1");
;;   |   go.push("\t\t} else {");
;;   |   go.push("\t\t\thigh = mid");
;;   |   go.push("\t\t}");
;;   |   go.push("\t}");
;;   |   go.push("\treturn nil");
;;   |   go.push("}");
;;   |   go.push("");
;;   | 
;; ==========================================================================
(set-info :smt-lib-version 2.6)
(set-info :status unsat)
(set-logic QF_BV)
(declare-const low (_ BitVec 64))
(declare-const high (_ BitVec 64))
(define-fun mid () (_ BitVec 64) (bvadd low (bvsdiv (bvsub high low) #x0000000000000002)))
(assert (bvsle #x0000000000000000 low))
(assert (bvslt low high))
(assert (not (and
    (= (bvsub ((_ sign_extend 1) high) ((_ sign_extend 1) low)) ((_ sign_extend 1) (bvsub high low)))
    (= (bvadd ((_ sign_extend 1) low) ((_ sign_extend 1) (bvsdiv (bvsub high low) #x0000000000000002))) ((_ sign_extend 1) mid))
    (bvsle #x0000000000000000 mid)
    (bvsle low mid)
    (bvslt mid high))))
(check-sat)
