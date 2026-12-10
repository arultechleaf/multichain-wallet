/** Solana account path. Wallets disagree, so the same phrase can show different SOL addresses. */
export type SolAddressType = 'phantom' | 'trust';

export const SOL_TYPES: { id: SolAddressType; label: string; path: number[] }[] = [
  { id: 'phantom', label: 'Phantom / Solflare', path: [44, 501, 0, 0] }, // m/44'/501'/0'/0'
  { id: 'trust', label: 'Trust Wallet / Ledger', path: [44, 501, 0] }, // m/44'/501'/0'
];

let current: SolAddressType = 'phantom';

export const getSolType = () => current;
export const setSolType = (t: SolAddressType) => { current = t; };
export const solTypeLabel = (t: SolAddressType) => SOL_TYPES.find((x) => x.id === t)?.label ?? t;
