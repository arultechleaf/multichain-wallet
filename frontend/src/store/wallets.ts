import { create } from 'zustand';
import { WalletMeta, walletService } from '../services/wallet.service';

/** The wallet list and which one is open, mirrored from secure storage for the UI. */
interface WalletsState {
  wallets: WalletMeta[];
  activeId: string | null;
  refresh: () => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
}

export const useWallets = create<WalletsState>((set, get) => ({
  wallets: [],
  activeId: null,
  async refresh() {
    const [wallets, activeId] = await Promise.all([walletService.list(), walletService.activeId()]);
    set({ wallets, activeId });
  },
  async rename(id, name) {
    await walletService.rename(id, name);
    await get().refresh();
  },
}));

/** Name of the open wallet. */
export const useActiveWalletName = () =>
  useWallets((s) => s.wallets.find((w) => w.id === s.activeId)?.name ?? 'My Wallet');
