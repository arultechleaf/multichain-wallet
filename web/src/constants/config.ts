/**
 * Backend URL (the same NestJS API the mobile app uses). NEXT_PUBLIC_API_URL wins; otherwise production
 * builds use the Render deployment and `next dev` uses the local backend. Calling localhost from a
 * deployed site made every request wait for a failure before the slower fallbacks ran.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL
  || (process.env.NODE_ENV === 'production' ? 'https://multichain-wallet.onrender.com/api' : 'http://localhost:3000/api');

/** Deployed ProofChainRegistry; leave empty to save proofs off-chain only. */
export const PROOF_REGISTRY = {
  chainId: process.env.NEXT_PUBLIC_PROOF_REGISTRY_CHAIN ?? 'sepolia',
  address: process.env.NEXT_PUBLIC_PROOF_REGISTRY_ADDRESS ?? '',
};

/** Lock the wallet after this long without activity (same as IDLE_LOCK_MS in services/vault). */
export const AUTO_LOCK_MS = 5 * 60_000;
