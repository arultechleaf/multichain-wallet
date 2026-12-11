import { formatUnits, parseUnits } from 'ethers';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Token, tokenBalances, tokensFor } from '../chains/tokens';
import { getChain } from '../constants/chains';
import { useAppStore, useChainAddress } from '../store';
import { isVisible } from './appVisible';
import { announceIncrease, balanceFeed } from './balanceFeed';
import { useBalanceVersion } from './useBalance';

const POLL_MS = 15_000;

/** USDT / USDC balances on the selected chain, kept up to date; empty on chains without known tokens (Bitcoin). */
export function useTokens() {
  const { chainId } = useAppStore();
  const address = useChainAddress();
  const chain = getChain(chainId);
  const version = useBalanceVersion(chainId, address);
  const [items, setItems] = useState<{ token: Token; balance: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const latest = useRef(0); // newest request; older answers are ignored
  const last = useRef<Map<string, string> | null>(null);
  const previous = useRef(new Map<string, string>());

  const load = useCallback(async (silent: boolean) => {
    if (!address || !tokensFor(chain).length) return setItems([]);
    const id = ++latest.current;
    if (!silent) setLoading(true);
    try {
      const next = await tokenBalances(chain, address);
      if (id !== latest.current) return;
      setItems(next);
      setError(false);
      const old = last.current;
      last.current = new Map(next.map((n) => [n.token.contract, n.balance]));
      if (!old) return;
      const changed = next.filter((n) => old.get(n.token.contract) !== n.balance);
      for (const { token, balance } of changed) {
        const before = old.get(token.contract) ?? '0';
        const gained = parseUnits(balance, token.decimals) - parseUnits(before, token.decimals);
        // Same balance as two reads ago = a node that lags behind, not new money.
        if (gained > 0n && previous.current.get(token.contract) !== balance) {
          announceIncrease({ chainId: chain.id, address, symbol: token.symbol, amount: formatUnits(gained, token.decimals) });
        }
        previous.current.set(token.contract, before);
      }
      if (changed.length) balanceFeed(chain.id, address).bump();
    } catch {
      if (id === latest.current && !silent) setError(true);
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [chain, address]);

  useEffect(() => {
    setItems([]);
    last.current = null;
    previous.current = new Map();
    load(false);
    const t = setInterval(() => { if (isVisible()) load(true); }, POLL_MS);
    return () => { latest.current += 1; clearInterval(t); };
  }, [load]);

  // The coin balance changed (a send, swap or receipt): tokens may have changed with it.
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    load(true);
  }, [version, load]);

  const reload = useCallback(() => load(false), [load]);
  return { items, loading, error, reload, supported: tokensFor(chain).length > 0 };
}
