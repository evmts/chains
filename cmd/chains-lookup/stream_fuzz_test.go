package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	chains "github.com/evmts/chains/src"
)

// Build queries with equivalent decimal spellings and physical line endings.
// Look up expected answers by enumeration, independently of both indexes.
func FuzzLookupStream(f *testing.F) {
	f.Add(uint64(1), uint8(0))
	f.Add(uint64(0), uint8(3))
	f.Add(^uint64(0), uint8(255))
	f.Add(chains.AllChains[len(chains.AllChains)-1].ChainID, uint8(64))
	f.Fuzz(func(t *testing.T, id uint64, variant uint8) {
		eol := "\n"
		if variant&1 != 0 {
			eol = "\r\n"
		}
		canonical := fmt.Sprint(id)
		padded := strings.Repeat("0", int(variant>>1)) + canonical
		path := queryFile(t, padded+eol+eol+canonical)
		out := filepath.Join(filepath.Dir(path), "answers.txt")
		file, err := os.Create(out)
		if err != nil {
			t.Fatal(err)
		}
		// Each fuzz worker runs cases serially in its own process.
		err = func() error {
			defer file.Close()
			saved := os.Stdout
			os.Stdout = file
			defer func() { os.Stdout = saved }()
			return run([]string{"chains-lookup", path})
		}()
		if err != nil {
			t.Fatal(err)
		}
		got, err := os.ReadFile(out)
		if err != nil {
			t.Fatal(err)
		}
		line := canonical + "\t-\n"
		for i := range chains.AllChains {
			if chain := &chains.AllChains[i]; chain.ChainID == id {
				line = hitLine(*chain)
				break
			}
		}
		if want := header() + line + line; string(got) != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	})
}
