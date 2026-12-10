import { useCallback, useEffect, useState } from 'react';
import { chainService } from '../services/chain.service';
import { useAppStore, useChainAddress } from '../store';

export function useBalance() {
  const chainId = useAppStore((s) => s.chainId);
  const address = useChainAddress();
  const [balance, setBalance] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    setError(null);
    try {
      setBalance(await chainService.balance(chainId, address));
    } catch (e: any) {
      console.warn(`[balance ${chainId}]`, e);
      setBalance(null);
      setError(`Network unreachable: ${e?.shortMessage ?? e?.message ?? String(e)}`.slice(0, 160));
    } finally {
      setLoading(false);
    }
  }, [address, chainId]);

  useEffect(() => {
    setBalance(null);
    refresh();
  }, [refresh]);
  return { balance, error, loading, refresh };
}
