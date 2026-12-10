import { create } from 'zustand';

interface AppState {
  /** EVM address: the account identity used for backend sign-in. */
  address: string | null;
  /** Receive address per chain id. */
  addresses: Record<string, string>;
  token: string | null;
  chainId: string;
  unlocked: boolean;
  setSession: (address: string, addresses: Record<string, string>, token: string | null) => void;
  setChain: (id: string) => void;
  setUnlocked: (v: boolean) => void;
  reset: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  address: null,
  addresses: {},
  token: null,
  chainId: 'ethereum',
  unlocked: false,
  setSession: (address, addresses, token) => set({ address, addresses, token }),
  setChain: (chainId) => set({ chainId }),
  setUnlocked: (unlocked) => set({ unlocked }),
  reset: () => set({ address: null, addresses: {}, token: null, unlocked: false, chainId: 'ethereum' }),
}));

/** The wallet's address on the selected chain. */
export const useChainAddress = () => useAppStore((s) => s.addresses[s.chainId] ?? null);
