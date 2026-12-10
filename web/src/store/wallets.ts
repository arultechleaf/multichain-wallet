import { create } from 'zustand';
import { WalletMeta, walletService } from '../services/wallet.service';

interface WalletsState {
  wallets: WalletMeta[];
  activeId: string | null;
  refresh: () => void;
  rename: (id: string, name: string) => void;
}

export const useWallets = create<WalletsState>((set, get) => ({
  wallets: [],
  activeId: null,
  refresh() {
    set({ wallets: walletService.list(), activeId: walletService.activeId() });
  },
  rename(id, name) {
    walletService.rename(id, name);
    get().refresh();
  },
}));

export const useActiveWalletName = () =>
  useWallets((s) => s.wallets.find((w) => w.id === s.activeId)?.name ?? 'My Wallet');
