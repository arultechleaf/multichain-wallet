/** Backend URL (the same NestJS API the mobile app uses). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';

/** Deployed ProofChainRegistry; leave empty to save proofs off-chain only. */
export const PROOF_REGISTRY = {
  chainId: process.env.NEXT_PUBLIC_PROOF_REGISTRY_CHAIN ?? 'sepolia',
  address: process.env.NEXT_PUBLIC_PROOF_REGISTRY_ADDRESS ?? '',
};

/** Lock the wallet after this long without activity. */
export const AUTO_LOCK_MS = 15 * 60_000;
