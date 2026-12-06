// Command chains-lookup answers chain ID queries from a file. The differential
// oracle (tests/differential.ts) compares its output with the Lean model, the
// Zig lookup and the TypeScript lookup.
//
// Usage: chains-lookup <queries.txt>
//
// The queries file holds one decimal chain ID per line. Output:
//
//	#registry TAB <registry size>
//	<id> TAB -                                              (miss)
//	<id> TAB <shortName as lowercase hex> TAB <rpc count>   (hit)
package main

import (
	"bufio"
	"encoding/hex"
	"fmt"
	"os"
	"strconv"

	chains "github.com/evmts/chains/src"
)

func run(args []string) error {
	if len(args) != 2 {
		return fmt.Errorf("usage: chains-lookup <queries.txt>")
	}
	file, err := os.Open(args[1])
	if err != nil {
		return err
	}
	defer file.Close()

	out := bufio.NewWriter(os.Stdout)
	fmt.Fprintf(out, "#registry\t%d\n", len(chains.AllChains))
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			continue
		}
		id, err := strconv.ParseUint(line, 10, 64)
		if err != nil {
			return fmt.Errorf("malformed query %q: %w", line, err)
		}
		chain := chains.GetChainByID(id)
		if indexed := chains.ChainByID[id]; indexed != chain {
			return fmt.Errorf("GetChainByID(%d) = %p but ChainByID[%d] = %p", id, chain, id, indexed)
		}
		if chain == nil {
			fmt.Fprintf(out, "%d\t-\n", id)
			continue
		}
		fmt.Fprintf(out, "%d\t%s\t%d\n", id, hex.EncodeToString([]byte(chain.ShortName)), len(chain.RPC))
	}
	if err := scanner.Err(); err != nil {
		return err
	}
	return out.Flush()
}

func main() {
	if err := run(os.Args); err != nil {
		fmt.Fprintln(os.Stderr, "chains-lookup:", err)
		os.Exit(1)
	}
}
