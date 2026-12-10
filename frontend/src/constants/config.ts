import Constants from 'expo-constants';

/**
 * Backend URL. Set EXPO_PUBLIC_API_URL to override.
 * Otherwise uses the dev machine's LAN IP (from Expo) so a phone on the same Wi-Fi can reach it.
 */
const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
const port = process.env.EXPO_PUBLIC_API_PORT ?? '3000';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? `http://${host}:${port}/api`;

/** Deployed ProofChainRegistry; leave empty to save proofs off-chain only. */
export const PROOF_REGISTRY = {
  chainId: process.env.EXPO_PUBLIC_PROOF_REGISTRY_CHAIN ?? 'sepolia',
  address: process.env.EXPO_PUBLIC_PROOF_REGISTRY_ADDRESS ?? '',
};

export const STORAGE_KEYS = { mnemonic: 'pc.mnemonic', token: 'pc.token' } as const;
