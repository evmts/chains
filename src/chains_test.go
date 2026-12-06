package chains_test

import (
	"math"
	"testing"

	"github.com/evmts/chains/src"
)

func TestCanonicalAndOverlayLookups(t *testing.T) {
	cases := []struct {
		id     uint64
		name   string
		symbol string
	}{
		{chains.ChainIDETH1, "Ethereum Mainnet", "ETH"},
		{chains.ChainIDOETH10, "OP Mainnet", "ETH"},
		{chains.ChainIDFLR14, "Flare Mainnet", "FLR"},
		{chains.ChainIDUNICHAIN130, "Unichain", "ETH"},
		{chains.ChainIDMONAD143, "Monad", "MON"},
		{chains.ChainIDHYPER_EVM999, "HyperEVM", "HYPE"},
		{chains.ChainIDMEGAETH4326, "MegaETH", "ETH"},
		{chains.ChainIDBASE8453, "Base", "ETH"},
		{chains.ChainIDARB142161, "Arbitrum One", "ETH"},
		{chains.ChainIDBERACHAIN80094, "Berachain", "BERA"},
	}
	for _, tc := range cases {
		got := chains.GetChainByID(tc.id)
		if got == nil || got.Name != tc.name || got.NativeCurrency.Symbol != tc.symbol {
			t.Fatalf("unexpected entry for %d: %#v", tc.id, got)
		}
	}
	if chains.ChainIDZERO_INTEROP33002 != chains.ChainIDZERO_EVM33002 {
		t.Fatal("compatibility alias ChainIDZERO_INTEROP33002 diverged")
	}
	if chains.ChainIDCROSS612055 != chains.ChainIDONE612055 {
		t.Fatal("compatibility alias ChainIDCROSS612055 diverged")
	}
	if chains.GetChainByID(0) != nil || chains.GetChainByID(math.MaxUint64) != nil {
		t.Fatal("found a chain for an unregistered ID")
	}
}

func TestRegistryRoundTripAndBinarySearchBoundaries(t *testing.T) {
	if len(chains.ChainByID) != len(chains.AllChains) {
		t.Fatal("chain map and registry sizes differ")
	}
	for i, chain := range chains.AllChains {
		if i > 0 && chains.AllChains[i-1].ChainID >= chain.ChainID {
			t.Fatalf("registry is not strictly ordered at chain %d", chain.ChainID)
		}
		if chains.ChainByID[chain.ChainID] != &chains.AllChains[i] || chains.GetChainByID(chain.ChainID) != &chains.AllChains[i] {
			t.Fatalf("lookup result differs from registry entry for chain %d", chain.ChainID)
		}
		if chain.ChainID > 1 && (i == 0 || chains.AllChains[i-1].ChainID != chain.ChainID-1) {
			if chains.GetChainByID(chain.ChainID-1) != nil {
				t.Fatalf("binary search found unregistered neighbor %d", chain.ChainID-1)
			}
		}
		if chain.ChainID < math.MaxUint64 && (i+1 == len(chains.AllChains) || chains.AllChains[i+1].ChainID != chain.ChainID+1) {
			if chains.GetChainByID(chain.ChainID+1) != nil {
				t.Fatalf("binary search found unregistered neighbor %d", chain.ChainID+1)
			}
		}
	}
}

func FuzzGetChainByID(f *testing.F) {
	for _, chain := range chains.AllChains {
		f.Add(chain.ChainID)
	}
	f.Add(uint64(0))
	f.Add(uint64(math.MaxUint64))
	f.Fuzz(func(t *testing.T, id uint64) {
		if got, want := chains.GetChainByID(id), chains.ChainByID[id]; got != want {
			t.Fatalf("lookup(%d) = %p, want %p", id, got, want)
		}
	})
}

// TestLookupParityGate is the zero-tolerance gate for the benchmarks: the binary
// search, the map index and a linear scan must agree on every registered ID, on
// both neighbors of every registered ID, and on the benchmark's miss IDs.
func TestLookupParityGate(t *testing.T) {
	linear := func(id uint64) *chains.Chain {
		for i := range chains.AllChains {
			if chains.AllChains[i].ChainID == id {
				return &chains.AllChains[i]
			}
		}
		return nil
	}
	checked := 0
	for i, chain := range chains.AllChains {
		for _, id := range []uint64{chain.ChainID - 1, chain.ChainID, chain.ChainID + 1, math.MaxUint64 - uint64(i)} {
			want := linear(id)
			if got := chains.GetChainByID(id); got != want {
				t.Fatalf("GetChainByID(%d) = %p, linear scan = %p", id, got, want)
			}
			if got := chains.ChainByID[id]; got != want {
				t.Fatalf("ChainByID[%d] = %p, linear scan = %p", id, got, want)
			}
			checked++
		}
	}
	t.Logf("parity gate: %d lookups x 3 paths, 0 divergences", checked)
}

var lookupResult *chains.Chain

func BenchmarkLookup(b *testing.B) {
	b.Run("Hit", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			lookupResult = chains.GetChainByID(chains.AllChains[i%len(chains.AllChains)].ChainID)
		}
		if lookupResult == nil {
			b.Fatal("hit benchmark returned no chain")
		}
	})
	b.Run("MapHit", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			lookupResult = chains.ChainByID[chains.AllChains[i%len(chains.AllChains)].ChainID]
		}
		if lookupResult == nil {
			b.Fatal("map hit benchmark returned no chain")
		}
	})
	b.Run("Miss", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			lookupResult = chains.GetChainByID(math.MaxUint64 - uint64(i))
		}
		if lookupResult != nil {
			b.Fatal("miss benchmark returned a chain")
		}
	})
}
