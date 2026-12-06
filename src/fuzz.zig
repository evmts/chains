const std = @import("std");
const chains = @import("chains");

fn linearLookup(chain_id: u64) ?chains.Chain {
    for (chains.all_chains) |chain| {
        if (chain.chain_id == chain_id) return chain;
    }
    return null;
}

fn verifyLookupAndInvariants(chain_id: u64) !void {
    const got = chains.getChainById(chain_id);
    const expected = linearLookup(chain_id);
    try std.testing.expectEqualDeep(expected, got);
    if (got) |chain| {
        try std.testing.expectEqual(chain_id, chain.chain_id);
        for (chain.rpc) |rpc| {
            try std.testing.expect(
                std.mem.startsWith(u8, rpc, "https://") or
                    std.mem.startsWith(u8, rpc, "http://"),
            );
            try std.testing.expect(std.mem.indexOf(u8, rpc, "${") == null);
        }
    }
}

fn fuzzOne(_: void, input: []const u8) anyerror!void {
    if (input.len == 0) {
        try verifyLookupAndInvariants(0);
        return;
    }
    var bytes: [8]u8 = .{0} ** 8;
    const count = @min(input.len, bytes.len);
    @memcpy(bytes[0..count], input[0..count]);
    const id = std.mem.readInt(u64, &bytes, .little);
    try verifyLookupAndInvariants(id);
    if (id > 0) try verifyLookupAndInvariants(id - 1);
    if (id < std.math.maxInt(u64)) try verifyLookupAndInvariants(id + 1);
}

test "fuzz getChainById parity with linear scan across corpus and arbitrary u64 bytes" {
    try std.testing.fuzz({}, fuzzOne, .{
        .corpus = &.{
            &std.mem.toBytes(@as(u64, 0)),
            &std.mem.toBytes(chains.chains.CHAIN_ID_ETH_1),
            &std.mem.toBytes(chains.chains.CHAIN_ID_OETH_10),
            &std.mem.toBytes(chains.chains.CHAIN_ID_FLR_14),
            &std.mem.toBytes(chains.chains.CHAIN_ID_MONAD_143),
            &std.mem.toBytes(chains.chains.CHAIN_ID_HYPER_EVM_999),
            &std.mem.toBytes(chains.chains.CHAIN_ID_MEGAETH_4326),
            &std.mem.toBytes(chains.chains.CHAIN_ID_BASE_8453),
            &std.mem.toBytes(chains.chains.CHAIN_ID_ARB1_42161),
            &std.mem.toBytes(chains.chains.CHAIN_ID_ZERO_INTEROP_33002),
            &std.mem.toBytes(chains.chains.CHAIN_ID_CROSS_612055),
            &std.mem.toBytes(std.math.maxInt(u64)),
        },
    });
}

pub fn main() !void {
    const iterations: usize = 25_000;
    var prng = std.Random.DefaultPrng.init(0x2026_0405_cafe_babe);
    const random = prng.random();

    var hits: usize = 0;
    var misses: usize = 0;

    // 1. Exhaustive boundary checks on every registered chain and immediate neighbors
    for (chains.all_chains) |chain| {
        const got = chains.getChainById(chain.chain_id) orelse return error.MissingRegisteredChain;
        if (got.chain_id != chain.chain_id) return error.ChainIdMismatch;
        for (got.rpc) |rpc| {
            if (!std.mem.startsWith(u8, rpc, "https://") and !std.mem.startsWith(u8, rpc, "http://")) {
                return error.InvalidRpcScheme;
            }
            if (std.mem.indexOf(u8, rpc, "${") != null) {
                return error.TemplateRpcLeaked;
            }
        }
        hits += 1;
    }

    // 2. High-iteration adversarial u64 fuzzing against linear scan oracle
    for (0..iterations) |i| {
        const id: u64 = switch (i % 5) {
            0 => chains.all_chains[random.uintLessThan(usize, chains.all_chains.len)].chain_id,
            1 => blk: {
                const base = chains.all_chains[random.uintLessThan(usize, chains.all_chains.len)].chain_id;
                break :blk if (random.boolean()) base +% 1 else base -% 1;
            },
            2 => random.uintLessThan(u64, 100_000),
            3 => blk: {
                const base = chains.all_chains[random.uintLessThan(usize, chains.all_chains.len)].chain_id;
                const shift: u6 = random.int(u6);
                break :blk base ^ (@as(u64, 1) << shift);
            },
            else => random.int(u64),
        };

        const got = chains.getChainById(id);
        const expected = linearLookup(id);
        if (got == null and expected != null) return error.FalseNegative;
        if (got != null and expected == null) return error.FalsePositive;
        if (got) |g| {
            const e = expected.?;
            if (g.chain_id != e.chain_id or !std.mem.eql(u8, g.short_name, e.short_name)) {
                return error.LookupDivergence;
            }
            hits += 1;
        } else {
            misses += 1;
        }
    }

    var buf: [256]u8 = undefined;
    var stdout_writer = std.fs.File.stdout().writer(&buf);
    const stdout = &stdout_writer.interface;
    try stdout.print(
        "zig fuzz passed: {d} adversarial probes + {d} exhaustive registry checks (hits={d}, misses={d})\n",
        .{ iterations, chains.all_chains.len, hits, misses },
    );
    try stdout.flush();
}
