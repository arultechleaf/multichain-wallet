'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authService } from '../services/auth.service';
import { vault } from '../services/vault';
import { walletService } from '../services/wallet.service';
import { useAppStore } from '../store';
import { useContacts } from '../store/contacts';
import { useNodes } from '../store/nodes';
import { usePrefs } from '../store/prefs';
import { useWallets } from '../store/wallets';

/** Loads addresses for the active wallet and signs in to the backend (if reachable). */
export async function openSession() {
  usePrefs.getState().load(); // applies the Bitcoin / Solana address type before deriving
  await Promise.all([useNodes.getState().load(), useContacts.getState().load()]);
  const addresses = await walletService.getAddresses();
  let token: string | null = null;
  try {
    token = (await authService.signIn()).token;
  } catch {
    // Backend offline: wallet still works; history and proofs need the backend.
  }
  const s = useAppStore.getState();
  s.setSession(addresses.ethereum, addresses, token);
  try {
    const saved = localStorage.getItem('pc.chain');
    if (saved && addresses[saved]) s.setChain(saved);
  } catch {}
  useWallets.getState().refresh();
  s.setUnlocked(true);
}

/**
 * After a page refresh: reopens the wallet without the password if this tab unlocked it and was
 * active in the last 5 minutes. One attempt at a time; false means the password is needed.
 */
let resuming: Promise<boolean> | null = null;
export function resumeSession(): Promise<boolean> {
  if (useAppStore.getState().unlocked) return Promise.resolve(true);
  resuming ??= (async () => {
    try {
      if (!(await vault.resume())) return false;
      await openSession();
      return true;
    } catch {
      vault.lock();
      return false;
    } finally {
      resuming = null;
    }
  })();
  return resuming;
}

export function lockWallet() {
  vault.lock();
  useAppStore.getState().reset();
}

/** Create / import / unlock, then open the dashboard. */
export function useSession() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await openSession();
      router.replace('/dashboard');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return {
    error,
    busy,
    /** New or imported phrase. `password` is required for the first wallet in this browser. */
    add: (phrase: string, password?: string) => run(async () => { await walletService.save(phrase, password); }),
    unlock: (password: string) => run(() => vault.unlock(password)),
  };
}
