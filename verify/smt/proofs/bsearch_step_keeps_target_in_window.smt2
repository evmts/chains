;; ==========================================================================
;; Theorem : bsearch_step_keeps_target_in_window
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   Loop-invariant preservation for the shared Zig/Go loop body, over an
;;   uninterpreted 64-bit table `id` and ALL low, high, target, k:
;;   if the target sits at index k inside the window (low <= k < high,
;;   id(k) = target) and the table is strictly increasing between k and the probed
;;   index, then after one iteration
;;     - id(middle) == target  implies  k == middle (the returned record is the one),
;;     - id(middle) <  target  implies  middle + 1 <= k < high,
;;     - id(middle) >  target  implies  low <= k < middle.
;;   So a registered chain ID is never discarded from the search window.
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
;; --- scripts/generate.ts:165 (emit:zig:getChainById)
;;   |   // Generate lookup function
;;   |   zig.push("pub fn getChainById(chain_id: u64) ?Chain {");
;;   |   zig.push("    var low: usize = 0;");
;;   |   zig.push("    var high: usize = all_chains.len;");
;;   |   zig.push("    while (low < high) {");
;;   |   zig.push("        const middle = low + (high - low) / 2;");
;;   |   zig.push("        const chain = all_chains[middle];");
;;   |   zig.push("        if (chain.chain_id == chain_id) return chain;");
;;   |   zig.push("        if (chain.chain_id < chain_id) {");
;;   |   zig.push("            low = middle + 1;");
;;   |   zig.push("        } else {");
;;   |   zig.push("            high = middle;");
;;   |   zig.push("        }");
;;   |   zig.push("    }");
;;   |   zig.push("    return null;");
;;   |   zig.push("}");
;;   | 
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
(set-logic QF_UFBV)
(declare-fun id ((_ BitVec 64)) (_ BitVec 64))
(declare-const low (_ BitVec 64))
(declare-const high (_ BitVec 64))
(declare-const k (_ BitVec 64))
(declare-const target (_ BitVec 64))
(define-fun mid () (_ BitVec 64) (bvadd low (bvudiv (bvsub high low) #x0000000000000002)))
(assert (bvule low k))
(assert (bvult k high))
(assert (= (id k) target))
(assert (=> (bvult k mid) (bvult (id k) (id mid))))
(assert (=> (bvult mid k) (bvult (id mid) (id k))))
(assert (not (and
    (=> (= (id mid) target) (= k mid))
    (=> (bvult (id mid) target) (and (bvule (bvadd mid #x0000000000000001) k) (bvult k high)))
    (=> (bvugt (id mid) target) (and (bvule low k) (bvult k mid))))))
(check-sat)
