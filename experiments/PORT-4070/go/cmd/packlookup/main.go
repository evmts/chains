// Command packlookup answers newline-separated chain IDs from a verified pack.
package main

import (
	"bufio"
	"fmt"
	"os"
	"strconv"

	pack "github.com/evmts/chains/experiments/PORT-4070/go"
)

func run(args []string) error {
	if len(args) != 5 {
		return fmt.Errorf("usage: packlookup <pack> <root> <manifest bytes> <queries.txt>")
	}
	file, err := os.Open(args[1])
	if err != nil {
		return err
	}
	defer file.Close()
	manifestBytes, err := strconv.Atoi(args[3])
	if err != nil {
		return err
	}
	registry, err := pack.Open(file, args[2], manifestBytes)
	if err != nil {
		return err
	}
	queries, err := os.Open(args[4])
	if err != nil {
		return err
	}
	defer queries.Close()
	out := bufio.NewWriter(os.Stdout)
	scanner := bufio.NewScanner(queries)
	for scanner.Scan() {
		id, err := strconv.ParseUint(scanner.Text(), 10, 64)
		if err != nil {
			return err
		}
		chain, err := registry.ChainByID(id)
		if err != nil {
			return err
		}
		if chain == nil {
			fmt.Fprintf(out, "%d\t-\n", id)
		} else {
			fmt.Fprintf(out, "%d\t%s\n", id, chain.Raw)
		}
	}
	if err := scanner.Err(); err != nil {
		return err
	}
	return out.Flush()
}

func main() {
	if err := run(os.Args); err != nil {
		fmt.Fprintln(os.Stderr, "packlookup:", err)
		os.Exit(1)
	}
}
