import { CHAIN_ID_MONAD143, allChains, getChainById } from "@tevm/chains";

const monad = getChainById(CHAIN_ID_MONAD143);
console.log(monad?.name, monad?.nativeCurrency.symbol);
console.log(monad?.rpc[0]);
console.log(monad?.explorers?.[0]?.url);

console.log(allChains.length);
console.log(getChainById(229));
console.log(getChainById(1.5));
