import type { Chain } from '../constants/chains';

/** One transfer as read from the chain, from the wallet's point of view. */
export interface ChainTx {
  hash: string;
  direction: 'in' | 'out';
  /** Decimal amount in the chain's coin (for outgoing Bitcoin/Solana this includes the fee). */
  amount: string;
  counterparty: string;
  /** Unix ms, null while unconfirmed. */
  timestamp: number | null;
  status: 'pending' | 'confirmed' | 'failed';
}

export type FeeSpeed = 'slow' | 'avg' | 'fast';
/** Preset speed, or a custom rate in the chain's unit (sat/vB for Bitcoin, gwei for EVM). */
export type FeeChoice = ({ speed: FeeSpeed } | { custom: number }) & {
  /** Bitcoin: mark the transaction replaceable (BIP125) so it can be sped up later. */
  rbf?: boolean;
};
export interface FeeOption { speed: FeeSpeed; rate: number; unit: 'sat/vB' | 'gwei'; eta: string }

/** Everything the app needs from one blockchain family. Keys are derived from the BIP39 seed on-device. */
export interface ChainAdapter {
  deriveAddress(seed: Uint8Array, chain: Chain): string;
  isValidAddress(address: string, chain: Chain): boolean;
  /** Decimal balance in the chain's coin. */
  balance(chain: Chain, address: string): Promise<string>;
  /** Decimal network fee for sending `amount` to `to`. */
  estimateFee(chain: Chain, from: string, to: string, amount: string, fee?: FeeChoice): Promise<string>;
  /** Signs on-device and broadcasts; returns the transaction hash. */
  send(chain: Chain, seed: Uint8Array, to: string, amount: string, fee?: FeeChoice): Promise<{ hash: string; from: string }>;
  /** Runs the payment on a node without signing it. Absent where nodes can't do that (Bitcoin, Tron transfers). */
  simulate?(chain: Chain, from: string, to: string, amount: string): Promise<{ ran: boolean; problem?: string; warnings: string[] }>;
  /** Slow / avg / fast presets; absent on chains with a fixed fee (Solana, Tron). */
  feeOptions?(chain: Chain): Promise<FeeOption[]>;
  /** Recent transfers, newest first; null when this chain has no history source configured. */
  history(chain: Chain, address: string): Promise<ChainTx[] | null>;
}
