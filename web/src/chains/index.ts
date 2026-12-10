import type { Chain, Family } from '../constants/chains';
import { bitcoinAdapter } from './bitcoin';
import { evmAdapter } from './evm';
import { solanaAdapter } from './solana';
import { tronAdapter } from './tron';
import type { ChainAdapter } from './types';

const ADAPTERS: Record<Family, ChainAdapter> = {
  evm: evmAdapter,
  bitcoin: bitcoinAdapter,
  solana: solanaAdapter,
  tron: tronAdapter,
};

export const adapterFor = (chain: Chain) => ADAPTERS[chain.family];
export type { ChainAdapter, ChainTx } from './types';
