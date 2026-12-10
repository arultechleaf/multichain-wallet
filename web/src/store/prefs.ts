import { create } from 'zustand';
import type { Currency } from '../hooks/useFx';
import { BtcAddressType, setBtcType } from '../chains/btcType';
import { SolAddressType, setSolType } from '../chains/solType';
import { setSeparateTestnet } from '../chains/evm';

/** Small user preferences, saved in this browser. */
interface Prefs {
  hideBalance: boolean;
  currency: Currency;
  btcAddressType: BtcAddressType;
  solAddressType: SolAddressType;
  showTestnets: boolean;
  /** EVM testnets use their own address (m/44'/1'/…) instead of the mainnet one. */
  separateTestnet: boolean;
  loaded: boolean;
  load: () => void;
  set: (p: Partial<Pick<Prefs, 'hideBalance' | 'currency' | 'btcAddressType' | 'solAddressType' | 'showTestnets' | 'separateTestnet'>>) => void;
}

const KEY = 'pc.prefs';

export const usePrefs = create<Prefs>((set, get) => ({
  hideBalance: false,
  currency: 'USD',
  btcAddressType: 'native',
  solAddressType: 'phantom',
  showTestnets: true,
  separateTestnet: false,
  loaded: false,
  load() {
    if (get().loaded) return;
    try {
      const raw = localStorage.getItem(KEY);
      set({ ...(raw ? JSON.parse(raw) : {}), loaded: true });
    } catch {
      set({ loaded: true });
    }
    setBtcType(get().btcAddressType);
    setSolType(get().solAddressType);
    setSeparateTestnet(get().separateTestnet);
  },
  set(p) {
    set(p);
    if (p.btcAddressType) setBtcType(p.btcAddressType);
    if (p.solAddressType) setSolType(p.solAddressType);
    if (p.separateTestnet !== undefined) setSeparateTestnet(p.separateTestnet);
    const { hideBalance, currency, btcAddressType, solAddressType, showTestnets, separateTestnet } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ hideBalance, currency, btcAddressType, solAddressType, showTestnets, separateTestnet }));
    } catch {}
  },
}));

export const initials = (name: string) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? 'W').slice(0, 2)).toUpperCase();
};
