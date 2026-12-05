//! Blockchain chain constants generated from ethereum-lists/chains and DefiLlama/chainlist.
const std = @import("std");

pub const chains = @import("chains.zig");
pub const Chain = chains.Chain;
pub const NativeCurrency = chains.NativeCurrency;
pub const Explorer = chains.Explorer;
pub const getChainById = chains.getChainById;
pub const all_chains = chains.all_chains;

test "public lookup finds canonical EVM chains and returns null for missing IDs" {
    const ethereum = getChainById(chains.CHAIN_ID_ETH_1).?;
    try std.testing.expectEqualStrings("Ethereum Mainnet", ethereum.name);
    try std.testing.expectEqualStrings("ETH", ethereum.native_currency.symbol);

    const optimism = getChainById(chains.CHAIN_ID_OETH_10).?;
    try std.testing.expectEqualStrings("OP Mainnet", optimism.name);

    const flare = getChainById(chains.CHAIN_ID_FLR_14).?;
    try std.testing.expectEqualStrings("Flare Mainnet", flare.name);
    try std.testing.expectEqualStrings("FLR", flare.native_currency.symbol);

    const base = getChainById(chains.CHAIN_ID_BASE_8453).?;
    try std.testing.expectEqualStrings("Base", base.name);

    const arbitrum = getChainById(chains.CHAIN_ID_ARB1_42161).?;
    try std.testing.expectEqualStrings("Arbitrum One", arbitrum.name);

    const unichain = getChainById(chains.CHAIN_ID_UNICHAIN_130).?;
    try std.testing.expectEqualStrings("Unichain", unichain.name);

    const berachain = getChainById(chains.CHAIN_ID_BERACHAIN_80094).?;
    try std.testing.expectEqualStrings("Berachain", berachain.name);

    const hyperevm = getChainById(chains.CHAIN_ID_HYPER_EVM_999).?;
    try std.testing.expectEqualStrings("HyperEVM", hyperevm.name);

    const monad = getChainById(chains.CHAIN_ID_MONAD_143).?;
    try std.testing.expectEqualStrings("Monad", monad.name);

    const megaeth = getChainById(chains.CHAIN_ID_MEGAETH_4326).?;
    try std.testing.expectEqualStrings("MegaETH", megaeth.name);

    try std.testing.expectEqual(chains.CHAIN_ID_ZERO_EVM_33002, chains.CHAIN_ID_ZERO_INTEROP_33002);
    try std.testing.expectEqual(chains.CHAIN_ID_ONE_612055, chains.CHAIN_ID_CROSS_612055);
    try std.testing.expect(getChainById(0) == null);
    try std.testing.expect(getChainById(std.math.maxInt(u64)) == null);
}

test "sorted chain IDs round-trip including endpoints and binary search neighbors" {
    var previous: u64 = 0;
    for (all_chains, 0..) |chain, idx| {
        try std.testing.expect(chain.chain_id > previous);
        try std.testing.expectEqualDeep(chain, getChainById(chain.chain_id).?);
        if (chain.chain_id > 1 and (idx == 0 or all_chains[idx - 1].chain_id != chain.chain_id - 1)) {
            try std.testing.expect(getChainById(chain.chain_id - 1) == null);
        }
        if (chain.chain_id < std.math.maxInt(u64) and (idx + 1 == all_chains.len or all_chains[idx + 1].chain_id != chain.chain_id + 1)) {
            try std.testing.expect(getChainById(chain.chain_id + 1) == null);
        }
        previous = chain.chain_id;
    }
}

test "seeded lookup agrees with a linear scan for sampled u64 IDs" {
    var prng = std.Random.DefaultPrng.init(54);
    const random = prng.random();
    for (0..1024) |i| {
        const id = if (i % 2 == 0) random.uintLessThan(u64, 10_000) else random.int(u64);
        var expected: ?Chain = null;
        for (all_chains) |chain| {
            if (chain.chain_id == id) {
                expected = chain;
                break;
            }
        }
        try std.testing.expectEqualDeep(expected, getChainById(id));
    }
}
