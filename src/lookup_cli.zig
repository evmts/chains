//! chains-lookup: answers chain ID queries from a file. The differential oracle
//! (tests/differential.ts) compares its output with the Lean model, the Go lookup
//! and the TypeScript lookup.
//!
//! Usage: chains-lookup <queries.txt>
//!
//! The queries file holds one decimal chain ID per line. Output:
//!   #registry TAB <registry size>
//!   <id> TAB -                                              (miss)
//!   <id> TAB <short_name as lowercase hex> TAB <rpc count>  (hit)
const std = @import("std");
const chains = @import("chains");

pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const allocator = init.arena.allocator();
    const args = try init.minimal.args.toSlice(allocator);
    if (args.len != 2) return error.Usage;
    const queries = try std.Io.Dir.cwd().readFileAlloc(io, args[1], allocator, .limited(256 << 20));

    var buf: [1 << 16]u8 = undefined;
    var stdout_writer = std.Io.File.stdout().writer(io, &buf);
    const stdout = &stdout_writer.interface;
    try stdout.print("#registry\t{d}\n", .{chains.all_chains.len});

    var lines = std.mem.tokenizeScalar(u8, queries, '\n');
    while (lines.next()) |line| {
        const id = try std.fmt.parseInt(u64, line, 10);
        if (chains.getChainById(id)) |chain| {
            if (chain.chain_id != id) return error.ChainIdMismatch;
            try stdout.print("{d}\t", .{id});
            for (chain.short_name) |byte| try stdout.print("{x:0>2}", .{byte});
            try stdout.print("\t{d}\n", .{chain.rpc.len});
        } else {
            try stdout.print("{d}\t-\n", .{id});
        }
    }
    try stdout.flush();
}
