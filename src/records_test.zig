const std = @import("std");
const chains = @import("chains");

const SourceChain = struct {
    name: []const u8,
    chain: []const u8,
    chainId: u64,
    networkId: ?u64 = null,
    shortName: []const u8,
    rpc: []const []const u8,
    nativeCurrency: chains.NativeCurrency,
    infoURL: ?[]const u8 = null,
    explorers: []const chains.Explorer = &.{},
};

// The expected values never pass through scripts/generate.ts, so a generator bug
// fails here even after the outputs are regenerated.
test "every record field matches data/*.json" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    const allocator = arena.allocator();

    // Lowest precedence first: later layers replace whole records.
    const layers = [_][]const u8{
        @embedFile("compatibility.json"),
        @embedFile("ethereum-lists.json"),
        @embedFile("chainlist.json"),
    };
    var merged: std.AutoHashMapUnmanaged(u64, SourceChain) = .empty;
    for (layers) |layer| {
        const snapshot = try std.json.parseFromSliceLeaky(
            struct { chains: []const SourceChain },
            allocator,
            layer,
            .{ .ignore_unknown_fields = true },
        );
        for (snapshot.chains) |chain| try merged.put(allocator, chain.chainId, chain);
    }

    try std.testing.expectEqual(merged.count(), chains.all_chains.len);
    for (chains.all_chains) |got| {
        errdefer std.debug.print("chain {d} differs from data/*.json\n", .{got.chain_id});
        const source = merged.get(got.chain_id) orelse return error.UnknownChain;

        // Zig projection: the network ID defaults to the chain ID, only HTTP(S)
        // RPCs are kept, an empty info URL is null, and explorers drop `standard`.
        var rpcs: std.ArrayList([]const u8) = .empty;
        for (source.rpc) |rpc| {
            if (std.mem.startsWith(u8, rpc, "https://") or std.mem.startsWith(u8, rpc, "http://"))
                try rpcs.append(allocator, rpc);
        }
        const info_url = source.infoURL orelse "";
        try std.testing.expectEqualDeep(chains.Chain{
            .name = source.name,
            .chain = source.chain,
            .chain_id = source.chainId,
            .network_id = source.networkId orelse source.chainId,
            .short_name = source.shortName,
            .rpc = rpcs.items,
            .native_currency = source.nativeCurrency,
            .info_url = if (info_url.len > 0) info_url else null,
            .explorers = source.explorers,
        }, got);
    }
}
