;; ==========================================================================
;; Theorem : zig_midpoint_usize_no_wrap
;; Suite   : verify/smt/run_smt_suite.py (generated; do not edit by hand)
;; Claim   :
;;   For ALL 64-bit unsigned low < high (Zig `usize` on 64-bit targets), the midpoint
;;   `middle = low + (high - low) / 2`:
;;     (1) does not wrap: the 65-bit sum equals the 64-bit result,
;;     (2) lies in the half-open window: low <= middle < high,
;;   so `all_chains[middle]` is always in bounds while `high <= all_chains.len`.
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
(assert (bvult low high))
(assert (not (and
    (= (bvadd ((_ zero_extend 1) low) ((_ zero_extend 1) (bvudiv (bvsub high low) #x0000000000000002))) ((_ zero_extend 1) mid))
    (bvule low mid)
    (bvult mid high))))
(check-sat)
