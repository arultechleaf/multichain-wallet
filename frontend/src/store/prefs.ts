import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import type { Currency } from '../hooks/useFx';
import { BtcAddressType, setBtcType } from '../chains/btcType';
import { SolAddressType, setSolType } from '../chains/solType';

/** Small user preferences, saved on the device. */
interface Prefs {
  walletName: string;
  hideBalance: boolean;
  /** Ask for fingerprint / face when opening the app. Sending always asks. */
  biometricUnlock: boolean;
  /** Fiat currency for balances and prices. */
  currency: Currency;
  /** Allow screenshots / screen recording across the app. Secret screens always block them. */
  allowScreenshots: boolean;
  /** Phone notification when coins are received. */
  receiveAlerts: boolean;
  /** Bitcoin address format (Legacy / SegWit / Native SegWit / Taproot). */
  btcAddressType: BtcAddressType;
  /** Solana account path style (Phantom / Trust Wallet). */
  solAddressType: SolAddressType;
  loaded: boolean;
  load: () => Promise<void>;
  set: (p: Partial<Pick<Prefs, 'walletName' | 'hideBalance' | 'biometricUnlock' | 'currency' | 'allowScreenshots' | 'receiveAlerts' | 'btcAddressType' | 'solAddressType'>>) => void;
}

const KEY = 'pc.prefs';
const CAPTURE_KEY = 'app-setting'; // separate from the phrase screens' keys, so they never unblock each other

const applyScreenshots = (allow: boolean) =>
  (allow ? allowScreenCaptureAsync(CAPTURE_KEY) : preventScreenCaptureAsync(CAPTURE_KEY)).catch(() => {});

export const usePrefs = create<Prefs>((set, get) => ({
  walletName: 'My Wallet',
  hideBalance: false,
  biometricUnlock: true,
  currency: 'INR',
  allowScreenshots: true,
  receiveAlerts: true,
  btcAddressType: 'native',
  solAddressType: 'phantom',
  loaded: false,
  async load() {
    if (get().loaded) return;
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      set({ ...(raw ? JSON.parse(raw) : {}), loaded: true });
    } catch {
      set({ loaded: true });
    }
    applyScreenshots(get().allowScreenshots);
    setBtcType(get().btcAddressType);
    setSolType(get().solAddressType);
  },
  set(p) {
    set(p);
    if (p.allowScreenshots !== undefined) applyScreenshots(p.allowScreenshots);
    if (p.btcAddressType) setBtcType(p.btcAddressType);
    if (p.solAddressType) setSolType(p.solAddressType);
    const { walletName, hideBalance, biometricUnlock, currency, allowScreenshots, receiveAlerts, btcAddressType, solAddressType } = get();
    SecureStore.setItemAsync(KEY, JSON.stringify({ walletName, hideBalance, biometricUnlock, currency, allowScreenshots, receiveAlerts, btcAddressType, solAddressType })).catch(() => {});
  },
}));

/** "My Wallet" -> "MW"; single word -> first two letters. */
export const initials = (name: string) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? 'W').slice(0, 2)).toUpperCase();
};
