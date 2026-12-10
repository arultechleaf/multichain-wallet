'use client';
import { CHAINS } from '../constants/chains';
import { useCallback, useEffect, useState } from 'react';
const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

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
const NATIVE_IDS = [...new Set(CHAINS.flatMap((chain) => !chain.testnet && chain.coingeckoId ? [chain.coingeckoId] : []))];
const NATIVE_URL = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(NATIVE_IDS.join(','))}&order=volume_desc&per_page=10&page=1&sparkline=true&price_change_percentage=1h,24h`;
/** Market feeds refresh every 30 seconds and share requests within each feed. */
const POLL_MS = 30_000;

interface MarketFeed {
  url: string;
  cache: MarketCoin[];
  fetchedAt: number;
  inflight: Promise<MarketCoin[]> | null;
}

const feeds: Record<'top' | 'native', MarketFeed> = {
  top: { url: URL, cache: [], fetchedAt: 0, inflight: null },
  native: { url: NATIVE_URL, cache: [], fetchedAt: 0, inflight: null },
};

function mapMarketRows(rows: Raw[]): MarketCoin[] {
  return rows.map((r) => ({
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
}

async function fetchFeed(feed: MarketFeed): Promise<MarketCoin[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(feed.url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`markets ${res.status}`);
    const rows: Raw[] = await res.json();
    feed.cache = mapMarketRows(rows);
    feed.fetchedAt = Date.now();
    return feed.cache;
  } finally {
    clearTimeout(timer);
  }
}

/** Each market feed reuses data for 25 seconds and joins any request already in progress. */
function loadFeed(feed: MarketFeed, force: boolean) {
  if (!force && feed.cache.length && Date.now() - feed.fetchedAt < POLL_MS - 5_000) return Promise.resolve(feed.cache);
  if (!feed.inflight) feed.inflight = fetchFeed(feed).finally(() => { feed.inflight = null; });
  return feed.inflight;
}

function useMarketFeed(feed: MarketFeed) {
  const [coins, setCoins] = useState<MarketCoin[]>(feed.cache);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(!feed.cache.length);
  const [updatedAt, setUpdatedAt] = useState<number | null>(feed.fetchedAt || null);

  const load = useCallback(async (force = false) => {
    try {
      setCoins(await loadFeed(feed, force));
      setUpdatedAt(feed.fetchedAt || null);
      setError(false);
    } catch (e) {
      if (process.env.NODE_ENV !== 'production') console.warn('[markets]', e);
      setError(true); // keep showing the last good list
    } finally {
      setLoading(false);
    }
  }, [feed]);

  useEffect(() => {
    load();
    const t = setInterval(() => { if (visible()) load(); }, POLL_MS);
    const onVis = () => { if (visible()) load(); }; document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  return { coins, error, loading, updatedAt, reload: () => load(true) };
}

/** Top 10 market assets by 24 h volume, refreshed every 30 seconds while the app is open. */
export function useMarkets() {
  return useMarketFeed(feeds.top);
}

/** Native coins for supported mainnets only; excludes ERC-20 and testnet assets. */
export function useNativeMarkets() {
  return useMarketFeed(feeds.native);
}

/** One coin from the shared market list (undefined until loaded or if it left the top 10). */
export function useMarketCoin(id: string) {
  const m = useMarkets();
  return { ...m, coin: m.coins.find((c) => c.id === id) };
}
