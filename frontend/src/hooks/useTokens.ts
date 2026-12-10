import { useCallback, useEffect, useState } from 'react';
import { Token, tokenBalances, tokensFor } from '../chains/tokens';
import { getChain } from '../constants/chains';
import { useAppStore, useChainAddress } from '../store';

/** USDT / USDC balances on the selected chain; empty on chains without known tokens (testnets, Bitcoin). */
export function useTokens() {
  const { chainId } = useAppStore();
  const address = useChainAddress();
  const chain = getChain(chainId);
  const [items, setItems] = useState<{ token: Token; balance: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const reload = useCallback(async () => {
    if (!address || !tokensFor(chain).length) return setItems([]);
    setLoading(true);
    try {
      setItems(await tokenBalances(chain, address));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [chain, address]);

  useEffect(() => {
    setItems([]);
    reload();
  }, [reload]);

  return { items, loading, error, reload, supported: tokensFor(chain).length > 0 };
}
