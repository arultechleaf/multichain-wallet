import { useEffect, useState } from 'react';
import { Holding, LiveToken, holdings, tokenList, tokenPrice } from '../chains/tokenData';
import type { Chain } from '../constants/chains';

/** Live token list + this wallet's holdings for a chain. Holdings refresh every 60 s. */
export function useLiveTokens(chain: Chain, owner: string | null) {
  const [list, setList] = useState<LiveToken[]>([]);
  const [held, setHeld] = useState<Holding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setList([]);
    setLoading(true);
    setError(false);
    tokenList(chain)
      .then((l) => live && setList(l))
      .catch((e) => { console.warn('[tokens] list failed', chain.id, e?.message); if (live) setError(true); })
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [chain.id, attempt]);

  useEffect(() => {
    let live = true;
    setHeld([]);
    const loadHeld = () => owner && holdings(chain, owner).then((h) => live && setHeld(h)).catch((e) => console.warn('[tokens] holdings failed', chain.id, e?.message));
    loadHeld();
    const t = setInterval(loadHeld, 60_000);
    return () => { live = false; clearInterval(t); };
  }, [chain.id, owner, attempt]);

  return { list, held, loading, error, retry: () => setAttempt((n) => n + 1) };
}

/** USD prices for several tokens (contract -> price), refreshed every 30 s. */
export function useLivePrices(chain: Chain, contracts: string[]) {
  const [prices, setPrices] = useState<Record<string, number>>({});
  const key = contracts.join(',');
  useEffect(() => {
    setPrices({});
    if (!contracts.length) return;
    let live = true;
    const load = async () => {
      const got = await Promise.all(contracts.map(async (c) => [c, await tokenPrice(chain, c)] as const));
      if (!live) return;
      setPrices((old) => {
        const next = { ...old };
        for (const [c, p] of got) if (p != null) next[c] = p;
        return next;
      });
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { live = false; clearInterval(t); };
  }, [chain.id, key]);
  return prices;
}

/** USD price of a token, refreshed every 30 s. */
export function useLivePrice(chain: Chain, contract: string | undefined) {
  const [price, setPrice] = useState<number | null>(null);
  useEffect(() => {
    setPrice(null);
    if (!contract) return;
    let live = true;
    const load = () => tokenPrice(chain, contract).then((p) => live && setPrice(p));
    load();
    const t = setInterval(load, 30_000);
    return () => { live = false; clearInterval(t); };
  }, [chain.id, contract]);
  return price;
}
