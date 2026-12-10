import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** One coin's market row from CoinGecko's /coins/markets. */
export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  image: string;
  price: number;
  change1h: number | null;
  change24h: number | null;
  volume24h: number;
  marketCap: number | null;
  /** Hourly prices for the last 24 h (from the 7-day sparkline). */
  spark24h: number[];
}

interface Raw {
  id: string; symbol: string; name: string; image: string; current_price: number; total_volume: number; market_cap: number | null;
  price_change_percentage_1h_in_currency?: number | null; price_change_percentage_24h_in_currency?: number | null;
  sparkline_in_7d?: { price: number[] };
}

const URL = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=volume_desc&per_page=10&page=1&sparkline=true&price_change_percentage=1h,24h';
/** CoinGecko's free tier allows ~30 calls/min; one shared call per minute is plenty. */
const POLL_MS = 60_000;

let cache: MarketCoin[] = [];
let fetchedAt = 0;
let inflight: Promise<MarketCoin[]> | null = null;

async function fetchMarkets(): Promise<MarketCoin[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(URL, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`markets ${res.status}`);
    const rows: Raw[] = await res.json();
    cache = rows.map((r) => ({
      id: r.id,
      symbol: r.symbol.toUpperCase(),
      name: r.name,
      image: r.image,
      price: r.current_price,
      change1h: r.price_change_percentage_1h_in_currency ?? null,
      change24h: r.price_change_percentage_24h_in_currency ?? null,
      volume24h: r.total_volume,
      marketCap: r.market_cap,
      spark24h: (r.sparkline_in_7d?.price ?? []).slice(-25),
    }));
    fetchedAt = Date.now();
    return cache;
  } finally {
    clearTimeout(timer);
  }
}

/** Shared by every screen: reuses data under a minute old and joins a running request. */
function loadMarkets(force: boolean) {
  if (!force && cache.length && Date.now() - fetchedAt < POLL_MS - 5_000) return Promise.resolve(cache);
  if (!inflight) inflight = fetchMarkets().finally(() => { inflight = null; });
  return inflight;
}

/** Top 10 coins by 24 h trading volume, refreshed every minute while the app is open. */
export function useMarkets() {
  const [coins, setCoins] = useState<MarketCoin[]>(cache);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(!cache.length);

  const load = useCallback(async (force = false) => {
    try {
      setCoins(await loadMarkets(force));
      setError(false);
    } catch (e) {
      if (__DEV__) console.warn('[markets]', e);
      setError(true); // keep showing the last good list
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => { if (AppState.currentState === 'active') load(); }, POLL_MS);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load]);

  return { coins, error, loading, reload: () => load(true) };
}

/** One coin from the shared market list (undefined until loaded or if it left the top 10). */
export function useMarketCoin(id: string) {
  const m = useMarkets();
  return { ...m, coin: m.coins.find((c) => c.id === id) };
}
