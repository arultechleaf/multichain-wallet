import { CHAINS, type Chain } from '../constants/chains';

/**
 * CAIP-2 chain ids (https://chainagnostic.org/CAIPs/caip-2): "<namespace>:<reference>".
 * Outside EVM the reference is taken from the genesis block hash, so it also proves which
 * network a node serves (see checkNode in nodes.ts).
 */
const GENESIS: Record<string, string> = {
  bitcoin: 'bip122:000000000019d6689c085ae165831e93',
  'bitcoin-testnet3': 'bip122:000000000933ea01ad0ee984209779ba',
  'bitcoin-testnet': 'bip122:00000000da84f2bafbbc53dee25a72ae',
  solana: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  'solana-devnet': 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
  tron: 'tron:0x2b6653dc',
  'tron-nile': 'tron:0xcd8690dc',
};

export function caip2(chain: Chain): string {
  const id = chain.family === 'evm' ? `eip155:${chain.chainId}` : GENESIS[chain.id];
  if (!id) throw new Error(`No CAIP-2 id for ${chain.id}`);
  return id;
}

export const chainFromCaip2 = (id: string): Chain | undefined => CHAINS.find((c) => caip2(c) === id);
