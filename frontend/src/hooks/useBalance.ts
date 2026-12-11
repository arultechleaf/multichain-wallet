import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAppStore, useChainAddress } from '../store';
import { EMPTY, balanceFeed } from './balanceFeed';

const nothing = () => () => {};

/** Coin balance on the selected chain. Updates by itself when money arrives or leaves. */
export function useBalance() {
  const chainId = useAppStore((s) => s.chainId);
  const address = useChainAddress();
  const feed = address ? balanceFeed(chainId, address) : null;
  useEffect(() => feed?.watch(), [feed]);
  const read = () => feed?.snapshot ?? EMPTY;
  const snapshot = useSyncExternalStore(feed?.subscribe ?? nothing, read, read);
  const refresh = useCallback(async () => { await feed?.refresh(); }, [feed]);
  return { ...snapshot, refresh };
}

/** Number that goes up each time a coin or token balance of `address` changes. Use it to reload related data. */
export function useBalanceVersion(chainId: string, address: string | null) {
  const feed = address ? balanceFeed(chainId, address) : null;
  const read = () => feed?.version ?? 0;
  return useSyncExternalStore(feed?.subscribe ?? nothing, read, read);
}
