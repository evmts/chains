;; ==========================================================================
;; Theorem : zig_window_shrinks_and_halves
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit unsigned low < high, with w = high - low and
;;   middle = low + (high - low) / 2, both successor windows of the Zig loop
;;     `low = middle + 1`  (width w1 = high - (middle + 1))
;;     `high = middle`     (width w2 = middle - low)
;;   satisfy: `middle + 1` does not wrap, w1 < w, w2 < w, w1 <= w / 2, w2 <= w / 2.
;;   The loop therefore terminates, and the window at least halves on every probe.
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
;; ==========================================================================
(set-info :smt-lib-version 2.6)
(set-info :status unsat)
(set-logic QF_BV)
(declare-const low (_ BitVec 64))
(declare-const high (_ BitVec 64))
(define-fun mid () (_ BitVec 64) (bvadd low (bvudiv (bvsub high low) #x0000000000000002)))
(define-fun w () (_ BitVec 64) (bvsub high low))
(define-fun w1 () (_ BitVec 64) (bvsub high (bvadd mid #x0000000000000001)))
(define-fun w2 () (_ BitVec 64) (bvsub mid low))
(assert (bvult low high))
(assert (not (and
    (bvugt (bvadd mid #x0000000000000001) mid)
    (bvule (bvadd mid #x0000000000000001) high)
    (bvult w1 w)
    (bvult w2 w)
    (bvule w1 (bvlshr w #x0000000000000001))
    (bvule w2 (bvlshr w #x0000000000000001)))))
(check-sat)
