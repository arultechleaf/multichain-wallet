import { router } from 'expo-router';
import { useState } from 'react';
import { authService } from '../services/auth.service';
import { walletService } from '../services/wallet.service';
import { useAppStore } from '../store';
import { useWallets } from '../store/wallets';
import { useContacts } from '../store/contacts';
import { useNodes } from '../store/nodes';
import { usePrefs } from '../store/prefs';

/** Saves the wallet, signs in to the backend (if reachable) and opens the app. */
export function useSession() {
  const { setSession, setUnlocked } = useAppStore();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const start = async (phrase?: string) => {
    setBusy(true);
    setError(null);
    try {
      if (phrase) await walletService.save(phrase);
      await usePrefs.getState().load(); // applies the saved Bitcoin address type before deriving
      await Promise.all([useNodes.getState().load(), useContacts.getState().load()]);
      const addresses = await walletService.getAddresses();
      let token: string | null = null;
      try {
        token = (await authService.signIn()).token;
      } catch {
        // Backend offline: wallet still works; history and proofs need the backend.
      }
      setSession(addresses.ethereum, addresses, token);
      await useWallets.getState().refresh();
      setUnlocked(true);
      router.replace('/(tabs)');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return { start, error, busy };
}
