import { formatUnits } from 'ethers';
import { useCallback, useEffect, useState } from 'react';
import type { ChainTx } from '../chains';
import { getChain } from '../constants/chains';
import { chainService } from '../services/chain.service';
import { transactionsService } from '../services/transactions.service';
import { useAppStore, useChainAddress } from '../store';

/**
 * Transfers on the selected chain, read from the chain's own API.
 * EVM chains need NEXT_PUBLIC_ETHERSCAN_API_KEY for that; without it, transfers sent from this app
 * (recorded by the backend) are shown instead.
 */
export function useHistory() {
  const { chainId, token } = useAppStore();
  const address = useChainAddress();
  const [items, setItems] = useState<ChainTx[]>([]);
  const [source, setSource] = useState<'chain' | 'backend' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    setError(null);
    try {
      // 1. Backend explorer proxy (Etherscan / Blockscout / blockchain.com).
      try {
        const viaBackend = await transactionsService.history(chainId, address);
        setItems(viaBackend);
        setSource('chain');
        return;
      } catch {
        // backend offline or no source for this chain: read the chain directly
      }
      const onChain = await chainService.history(chainId, address);
      if (onChain) {
        setItems(onChain);
        setSource('chain');
        return;
      }
      if (!token) {
        setItems([]);
        setSource(null);
        return;
      }
      const chain = getChain(chainId);
      const me = address.toLowerCase();
      const records = (await transactionsService.list()).filter((t) => t.chainId === chainId);
      setItems(records.map((t): ChainTx => ({
        hash: t.hash,
        direction: t.to.toLowerCase() === me ? 'in' : 'out',
        amount: formatUnits(t.value, chain.decimals),
        counterparty: t.to.toLowerCase() === me ? t.from : t.to,
        timestamp: new Date(t.createdAt).getTime(),
        status: t.status === 'not_found' ? 'failed' : t.status,
      })));
      setSource('backend');
    } catch (e: any) {
      setError(e.message ?? 'History unavailable');
    } finally {
      setLoading(false);
    }
  }, [address, chainId, token]);

  useEffect(() => {
    setItems([]);
    reload();
  }, [reload]);

  return { items, source, error, loading, reload };
}
