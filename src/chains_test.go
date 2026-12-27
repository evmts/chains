package chains_test

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"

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

// TestRecordsMatchSourceLayers compares every field of every generated record with
// data/*.json. The expected values never pass through scripts/generate.ts, so a
// generator bug fails here even after the outputs are regenerated.
func TestRecordsMatchSourceLayers(t *testing.T) {
	type sourceChain struct {
		chains.Chain
		NetworkID *uint64 `json:"networkId"` // shadows Chain.NetworkID to detect absence
	}
	want := map[uint64]chains.Chain{}
	// Lowest precedence first: later layers replace whole records.
	for _, layer := range []string{"compatibility", "ethereum-lists", "chainlist"} {
		data, err := os.ReadFile("../data/" + layer + ".json")
		if err != nil {
			t.Fatal(err)
		}
		var snapshot struct {
			Chains []sourceChain `json:"chains"`
		}
		if err := json.Unmarshal(data, &snapshot); err != nil {
			t.Fatalf("%s: %v", layer, err)
		}
		for _, source := range snapshot.Chains {
			chain := source.Chain
			// Go projection: the network ID defaults to the chain ID, only HTTP(S)
			// RPCs are kept, and empty optional values are omitted.
			chain.NetworkID = chain.ChainID
			if source.NetworkID != nil {
				chain.NetworkID = *source.NetworkID
			}
			rpcs := []string{}
			for _, rpc := range chain.RPC {
				if strings.HasPrefix(rpc, "https://") || strings.HasPrefix(rpc, "http://") {
					rpcs = append(rpcs, rpc)
				}
			}
			chain.RPC = rpcs
			if chain.InfoURL != nil && *chain.InfoURL == "" {
				chain.InfoURL = nil
			}
			if len(chain.Explorers) == 0 {
				chain.Explorers = nil
			}
			for i, explorer := range chain.Explorers {
				if explorer.Standard != nil && *explorer.Standard == "" {
					chain.Explorers[i].Standard = nil
				}
			}
			want[chain.ChainID] = chain
		}
	}
	if len(chains.AllChains) != len(want) {
		t.Fatalf("registry has %d chains, data layers have %d", len(chains.AllChains), len(want))
	}
	for _, got := range chains.AllChains {
		if !reflect.DeepEqual(got, want[got.ChainID]) {
			gotJSON, _ := json.Marshal(got)
			wantJSON, _ := json.Marshal(want[got.ChainID])
			t.Fatalf("chain %d differs from data/*.json\n got: %s\nwant: %s", got.ChainID, gotJSON, wantJSON)
		}
	}
}

func linearLookup(id uint64) *chains.Chain {
	for i := range chains.AllChains {
		if chains.AllChains[i].ChainID == id {
			return &chains.AllChains[i]
		}
	}
	return nil
}

func FuzzGetChainByID(f *testing.F) {
	for _, chain := range chains.AllChains {
		f.Add(chain.ChainID)
		if chain.ChainID > 0 {
			f.Add(chain.ChainID - 1)
		}
		if chain.ChainID < math.MaxUint64 {
			f.Add(chain.ChainID + 1)
		}
	}
	f.Add(uint64(0))
	f.Add(uint64(math.MaxUint64))
	f.Fuzz(func(t *testing.T, id uint64) {
		want := linearLookup(id)
		if got := chains.ChainByID[id]; got != want {
			t.Fatalf("ChainByID[%d] = %p, linear scan = %p", id, got, want)
		}
		if got := chains.GetChainByID(id); got != want {
			t.Fatalf("lookup(%d) = %p, want %p", id, got, want)
		}
	})
}

// lookupParity is the zero-tolerance gate for the benchmarks: the binary
// search, the map index and a linear scan must agree on every registered ID, on
// both neighbors of every registered ID, and on the benchmark's miss IDs.
func lookupParity(index map[uint64]*chains.Chain) error {
	for i, chain := range chains.AllChains {
		for _, id := range []uint64{chain.ChainID - 1, chain.ChainID, chain.ChainID + 1, math.MaxUint64 - uint64(i)} {
			want := linearLookup(id)
			if got := chains.GetChainByID(id); got != want {
				return fmt.Errorf("GetChainByID(%d) = %p, linear scan = %p", id, got, want)
			}
			if got := index[id]; got != want {
				return fmt.Errorf("ChainByID[%d] = %p, linear scan = %p", id, got, want)
			}
		}
	}
	return nil
}

func requireLookupParity(t testing.TB) {
	t.Helper()
	if err := lookupParity(chains.ChainByID); err != nil {
		t.Fatal(err)
	}
	t.Logf("parity gate: %d lookups x 3 paths, 0 divergences", 4*len(chains.AllChains))
}

func TestLookupParityGate(t *testing.T) {
	requireLookupParity(t)
}

func TestLookupParityRejectsInteriorDisagreement(t *testing.T) {
	index := make(map[uint64]*chains.Chain, len(chains.ChainByID))
	for id, chain := range chains.ChainByID {
		index[id] = chain
	}
	delete(index, chains.AllChains[len(chains.AllChains)/2].ChainID)
	if err := lookupParity(index); err == nil {
		t.Fatal("benchmark gate accepted a missing interior entry")
	}
}

var lookupResult *chains.Chain

func BenchmarkLookup(b *testing.B) {
	requireLookupParity(b)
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
			lookupResult = chains.GetChainByID(math.MaxUint64 - uint64(i%len(chains.AllChains)))
		}
		if lookupResult != nil {
			b.Fatal("miss benchmark returned a chain")
		}
	})
	// Query patterns typical of consumer code. Validate every query against
	// the linear oracle before timing, including gaps not in the smoke gate.
	var gaps, wide, mixed []uint64
	for i, row := range chains.AllChains {
		if row.ChainID > math.MaxUint32 {
			wide = append(wide, row.ChainID)
		}
		if i == 0 {
			continue
		}
		lower := chains.AllChains[i-1].ChainID
		if row.ChainID-lower > 1 {
			gap := lower + (row.ChainID-lower)/2
			gaps = append(gaps, gap)
			mixed = append(mixed, lower, gap, row.ChainID)
		}
	}
	for _, workload := range []struct {
		name    string
		ids     []uint64
		indexed bool
	}{
		{"MapMiss", gaps, true},
		{"BinaryInteriorMiss", gaps, false},
		{"BinaryMixed", mixed, false},
		{"MapMixed", mixed, true},
		{"BinaryWideID", wide, false},
		{"BinaryHotSet", []uint64{chains.ChainIDETH1, chains.ChainIDBASE8453, chains.ChainIDOETH10, chains.ChainIDARB142161}, false},
	} {
		b.Run(workload.name, func(b *testing.B) {
			ids := workload.ids
			if len(ids) == 0 {
				b.Fatal("empty query workload")
			}
			lookup := chains.GetChainByID
			if workload.indexed {
				lookup = func(id uint64) *chains.Chain { return chains.ChainByID[id] }
			}
			want := make([]*chains.Chain, len(ids))
			for i, id := range ids {
				want[i] = linearLookup(id)
				if lookup(id) != want[i] {
					b.Fatalf("lookup mismatch for %d", id)
				}
			}
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				lookupResult = lookup(ids[i%len(ids)])
			}
			b.StopTimer()
			if lookupResult != want[(b.N-1)%len(ids)] {
				b.Fatal("final lookup diverged")
			}
		})
	}

}

func TestDigitPrefixedRecordsAreExported(t *testing.T) {
	for id, record := range map[uint64]chains.Chain{
		chains.ChainID5IRE995:     chains.Chain5ire995,
		chains.ChainID0G16661:     chains.Chain0g16661,
		chains.ChainID1MONEY21210: chains.Chain1money21210,
	} {
		if got := chains.GetChainByID(id); got == nil || !reflect.DeepEqual(*got, record) {
			t.Errorf("exported record differs from lookup for %d", id)
		}
	}
}

func TestChainJSONUsesDocumentedConsumerKeys(t *testing.T) {
	value := chains.Chain{Name: "Test", Chain: "TEST", ChainID: 23, NetworkID: 0, ShortName: "t", RPC: []string{}, NativeCurrency: chains.NativeCurrency{Name: "Coin", Symbol: "C", Decimals: 0}}
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{"name": "Test", "chain": "TEST", "chainId": float64(23), "networkId": float64(0), "shortName": "t", "rpc": []any{}, "nativeCurrency": map[string]any{"name": "Coin", "symbol": "C", "decimals": float64(0)}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("unexpected consumer JSON %s", data)
	}
}

func TestExplorerJSONDistinguishesAbsentAndExplicitStandard(t *testing.T) {
	empty := ""
	got, err := json.Marshal([]chains.Explorer{{Name: "a", URL: "a"}, {Name: "b", URL: "b", Standard: &empty}})
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != `[{"name":"a","url":"a"},{"name":"b","url":"b","standard":""}]` {
		t.Fatalf("unexpected explorer JSON %s", got)
	}
}

func TestConsumerJSONRetainsMaximumNumericFields(t *testing.T) {
	const data = `{"chainId":9007199254740991,"networkId":9007199254740990,"nativeCurrency":{"decimals":255}}`
	var value chains.Chain
	if err := json.Unmarshal([]byte(data), &value); err != nil {
		t.Fatal(err)
	}
	if value.ChainID != 9007199254740991 || value.NetworkID != 9007199254740990 || value.NativeCurrency.Decimals != 255 {
		t.Fatalf("numeric field loss: %#v", value)
	}
}

func TestConsumerJSONRejectsDecimalOverflow(t *testing.T) {
	var value chains.Chain
	if err := json.Unmarshal([]byte(`{"nativeCurrency":{"decimals":256}}`), &value); err == nil {
		t.Fatal("expected overflow error")
	}
}

func TestChainIndexSerializesAsDecimalKeyedObject(t *testing.T) {
	data, err := json.Marshal(chains.ChainByID)
	if err != nil {
		t.Fatal(err)
	}
	var index map[string]chains.Chain
	if err := json.Unmarshal(data, &index); err != nil {
		t.Fatal(err)
	}
	if len(index) != len(chains.AllChains) {
		t.Fatalf("wrong index size %d", len(index))
	}
	for _, row := range chains.AllChains {
		key := fmt.Sprint(row.ChainID)
		if index[key].ChainID != row.ChainID {
			t.Fatalf("missing decimal key %s", key)
		}
	}
}

func TestParityGateRejectsValueCopyAtCanonicalPointer(t *testing.T) {
	index := make(map[uint64]*chains.Chain, len(chains.ChainByID))
	for id, chain := range chains.ChainByID {
		index[id] = chain
	}
	clone := chains.AllChains[0]
	index[clone.ChainID] = &clone
	if err := lookupParity(index); err == nil {
		t.Fatal("detached equivalent record should fail the pointer parity check")
	}
}

func TestParityGateRejectsSpuriousHitAtUpperMiss(t *testing.T) {
	index := make(map[uint64]*chains.Chain, len(chains.ChainByID))
	for id, chain := range chains.ChainByID {
		index[id] = chain
	}
	index[math.MaxUint64] = &chains.AllChains[0]
	if err := lookupParity(index); err == nil {
		t.Fatal("unregistered ID should be a miss")
	}
}

func FuzzChainJSONRoundTrip(f *testing.F) {
	f.Add(uint64(1), uint64(0), uint8(18), "Ethereum", "ETH", true)
	f.Add(uint64(9007199254740991), uint64(42), uint8(255), "⚡", "币", false)
	f.Fuzz(func(t *testing.T, id, network uint64, decimals uint8, name, symbol string, info bool) {
		if !utf8.ValidString(name) || !utf8.ValidString(symbol) {
			return
		}
		row := chains.Chain{ChainID: id, NetworkID: network, Name: name, RPC: []string{}, NativeCurrency: chains.NativeCurrency{Decimals: decimals, Symbol: symbol}}
		if info {
			row.InfoURL = &name
			row.Explorers = []chains.Explorer{{Name: name, Standard: &symbol}}
		}
		data, err := json.Marshal(row)
		if err != nil {
			t.Fatal(err)
		}
		var result chains.Chain
		if err := json.Unmarshal(data, &result); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(result, row) {
			t.Fatalf("round trip changed record %#v to %#v", row, result)
		}
	})
}
