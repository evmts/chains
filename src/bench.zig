const std = @import("std");
const chains = @import("chains");

const Lookup = enum { hit, miss };

const passes_per_batch = 8;
const warmup_batches = 8;
const sample_batches = 64;

fn missId(index: usize) u64 {
    return std.math.maxInt(u64) - @as(u64, @intCast(index));
}

/// Zero-tolerance parity gate, run before any timing: every registered chain must
/// resolve to its own record, and every miss ID must resolve to nothing, according
/// to a linear scan of the registry.
fn parityGate() !usize {
    var checked: usize = 0;
    for (chains.all_chains, 0..) |chain, index| {
        const got = chains.getChainById(chain.chain_id) orelse return error.LookupParityViolation;
        if (got.chain_id != chain.chain_id) return error.LookupParityViolation;
        if (!std.mem.eql(u8, got.short_name, chain.short_name)) return error.LookupParityViolation;
        const miss = missId(index);
        for (chains.all_chains) |other| {
            if (other.chain_id == miss) return error.MissWorkloadHitsRegistry;
        }
        if (chains.getChainById(miss) != null) return error.LookupParityViolation;
        checked += 2;
    }
    return checked;
}

fn runBatch(io: std.Io, comptime kind: Lookup) !u64 {
    const count = chains.all_chains.len * passes_per_batch;
    var found: usize = 0;
    const clock: std.Io.Clock = .awake;
    const start = clock.now(io);
    for (0..count) |index| {
        const id = switch (kind) {
            .hit => chains.all_chains[index % chains.all_chains.len].chain_id,
            .miss => missId(index % chains.all_chains.len),
        };
        const exists = chains.getChainById(id) != null;
        std.mem.doNotOptimizeAway(exists);
        found += @intFromBool(exists);
    }
    const elapsed = start.durationTo(clock.now(io)).toNanoseconds();
    const expected = if (kind == .hit) count else 0;
    if (found != expected) return error.UnexpectedLookupResult;
    return @intCast(elapsed);
}

fn percentile(sorted: []const u64, p: usize) u64 {
    const rank = (p * sorted.len + 99) / 100;
    return sorted[@max(rank, 1) - 1];
}

fn report(comptime kind: Lookup, samples: []u64) void {
    std.mem.sort(u64, samples, {}, std.sort.asc(u64));
    const ops: f64 = @floatFromInt(chains.all_chains.len * passes_per_batch);
    const p25: f64 = @floatFromInt(percentile(samples, 25));
    const p75: f64 = @floatFromInt(percentile(samples, 75));
    std.debug.print("{s}: min {d:.1} p50 {d:.1} p95 {d:.1} p99 {d:.1} IQR {d:.1} ns/op ({d} batches x {d} lookups)\n", .{
        @tagName(kind),
        @as(f64, @floatFromInt(samples[0])) / ops,
        @as(f64, @floatFromInt(percentile(samples, 50))) / ops,
        @as(f64, @floatFromInt(percentile(samples, 95))) / ops,
        @as(f64, @floatFromInt(percentile(samples, 99))) / ops,
        (p75 - p25) / ops,
        samples.len,
        chains.all_chains.len * passes_per_batch,
    });
}

pub fn main(init: std.process.Init) !void {
    const checked = try parityGate();
    std.debug.print("parity gate: {d} lookups against a linear scan, 0 divergences\n", .{checked});

    for (0..warmup_batches) |_| {
        _ = try runBatch(init.io, .hit);
        _ = try runBatch(init.io, .miss);
    }
    // Interleave the workloads batch by batch so machine drift affects both equally.
    var hit_samples: [sample_batches]u64 = undefined;
    var miss_samples: [sample_batches]u64 = undefined;
    for (0..sample_batches) |batch| {
        if (batch % 2 == 0) {
            hit_samples[batch] = try runBatch(init.io, .hit);
            miss_samples[batch] = try runBatch(init.io, .miss);
        } else {
            miss_samples[batch] = try runBatch(init.io, .miss);
            hit_samples[batch] = try runBatch(init.io, .hit);
        }
    }
    report(.hit, &hit_samples);
    report(.miss, &miss_samples);
}
