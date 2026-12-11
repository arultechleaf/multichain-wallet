import { formatUnits } from 'ethers';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChainTx } from '../chains';
import { getChain } from '../constants/chains';
import { chainService } from '../services/chain.service';
import { transactionsService } from '../services/transactions.service';
import { useAppStore, useChainAddress } from '../store';
import { useBalanceVersion } from './useBalance';

/** After a balance change, look again at these times: explorers list a new transfer later than the balance shows it. */
const RELOAD_AFTER_MS = [0, 10_000, 30_000, 75_000];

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

  const version = useBalanceVersion(chainId, address);
  const latest = useRef(0); // newest request; older answers are ignored

  const load = useCallback(async (silent: boolean) => {
    if (!address) return;
    const id = ++latest.current;
    const current = () => id === latest.current;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      // 1. Backend explorer proxy (Etherscan / Blockscout / blockchain.com).
      try {
        const viaBackend = await transactionsService.history(chainId, address);
        if (!current()) return;
        setItems(viaBackend);
        setError(null);
        setSource('chain');
        return;
      } catch {
        // backend offline or no source for this chain: read the chain directly
      }
      const onChain = await chainService.history(chainId, address);
      if (!current()) return;
      if (onChain) {
        setError(null);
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
      if (!current()) return;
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
      if (current() && !silent) setError(e.message ?? 'History unavailable');
    } finally {
      if (current()) setLoading(false);
    }
  }, [address, chainId, token]);

  useEffect(() => {
    setItems([]);
    load(false);
    return () => { latest.current += 1; };
  }, [load]);

  const seen = useRef({ load, version });
  useEffect(() => {
    const before = seen.current;
    seen.current = { load, version };
    if (before.load !== load || before.version === version) return;
    const timers = RELOAD_AFTER_MS.map((ms) => setTimeout(() => load(true), ms));
    return () => timers.forEach(clearTimeout);
  }, [version, load]);

  const reload = useCallback(() => load(false), [load]);

  return { items, source, error, loading, reload };
}
