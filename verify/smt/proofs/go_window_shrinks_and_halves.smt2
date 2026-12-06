;; ==========================================================================
;; Theorem : go_window_shrinks_and_halves
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit signed 0 <= low < high, with w = high - low and
;;   mid = low + (high-low)/2, both successor windows of the Go loop
;;     `low = mid + 1`  (width w1 = high - (mid + 1))
;;     `high = mid`     (width w2 = mid - low)
;;   satisfy: `mid + 1` does not overflow, 0 <= w1 < w, 0 <= w2 < w, w1 <= w / 2,
;;   w2 <= w / 2. The loop therefore terminates, and the window at least halves.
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
(define-fun w () (_ BitVec 64) (bvsub high low))
(define-fun w1 () (_ BitVec 64) (bvsub high (bvadd mid #x0000000000000001)))
(define-fun w2 () (_ BitVec 64) (bvsub mid low))
(assert (bvsle #x0000000000000000 low))
(assert (bvslt low high))
(assert (not (and
    (bvsgt (bvadd mid #x0000000000000001) mid)
    (bvsle (bvadd mid #x0000000000000001) high)
    (bvsle #x0000000000000000 w1)
    (bvslt w1 w)
    (bvsle #x0000000000000000 w2)
    (bvslt w2 w)
    (bvsle w1 (bvsdiv w #x0000000000000002))
    (bvsle w2 (bvsdiv w #x0000000000000002)))))
(check-sat)
