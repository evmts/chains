package main

import (
	"fmt"

	chains "github.com/evmts/chains/src"
)

func main() {
	monad := chains.GetChainByID(chains.ChainIDMONAD143)
	fmt.Println(monad.Name, monad.NativeCurrency.Symbol)
	fmt.Println(monad.RPC[0])
	fmt.Println(len(chains.AllChains), chains.GetChainByID(229) == nil)
}
