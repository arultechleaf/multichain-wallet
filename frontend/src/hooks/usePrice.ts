import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { API_URL } from '../constants/config';

type Series = number[];
export type Range = '1H' | '1D' | '1W' | '1M' | '1Y';
export const RANGES: Range[] = ['1H', '1D', '1W', '1M', '1Y'];

/** CoinGecko `days` per range (1H takes the last hour of the 1-day series). */
const DAYS: Record<Range, number> = { '1H': 1, '1D': 1, '1W': 7, '1M': 30, '1Y': 365 };
/** Binance kline interval + count per range. */
const KLINES: Record<Range, [string, number]> = { '1H': ['1m', 60], '1D': ['15m', 96], '1W': ['1h', 168], '1M': ['4h', 180], '1Y': ['1d', 365] };

/** CoinGecko id -> Binance USDT pair, used when CoinGecko rate-limits (HTTP 429) or fails. */
const BINANCE: Record<string, string> = {
  ethereum: 'ETHUSDT',
  bitcoin: 'BTCUSDT',
  solana: 'SOLUSDT',
  tron: 'TRXUSDT',
  binancecoin: 'BNBUSDT',
  'polygon-ecosystem-token': 'POLUSDT',
  'avalanche-2': 'AVAXUSDT',
};

/** Last good series per coin + range, so a failed refresh (or switching) keeps showing a price. */
const cache = new Map<string, Series>();
/** When each key was last fetched OK; screens asking again within FRESH_MS reuse the cache. */
const fetchedAt = new Map<string, number>();
/** Requests already running, so several screens asking for the same key share one request. */
const inflight = new Map<string, Promise<Series | null>>();
const FRESH_MS = 25_000;
const POLL_MS = 30_000;

/** fetch with a timeout, so a slow fallback can't leave the price stuck loading. */
async function fetchT(url: string, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** 1H: keep only the final hour of a 1-day series of [ms, price] pairs. */
const lastHour = (pairs: [number, number][]) => {
  const end = pairs.length ? pairs[pairs.length - 1][0] : 0;
  const hour = pairs.filter((p) => p[0] >= end - 3_600_000);
  return (hour.length >= 2 ? hour : pairs.slice(-12)).map((p) => p[1]);
};

async function fromBackend(id: string, range: Range): Promise<Series> {
  if (range === '1H') throw new Error('backend has no 1H'); // backend returns ~hourly points
  const res = await fetchT(`${API_URL}/prices/${encodeURIComponent(id)}?days=${DAYS[range]}`, 5000);
  if (!res.ok) throw new Error(`backend ${res.status}`);
  const json: { price: number; change24h: number; points: number[] } = await res.json();
  if (json.points?.length) return json.points;
  return [json.price / (1 + json.change24h / 100), json.price];
}

async function fromCoinGecko(id: string, range: Range): Promise<Series> {
  const res = await fetchT(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=${DAYS[range]}`);
  if (!res.ok) throw new Error(`coingecko ${res.status}`);
  const json: { prices: [number, number][] } = await res.json();
  return range === '1H' ? lastHour(json.prices) : json.prices.map((p) => p[1]);
}

async function fromBinance(id: string, range: Range): Promise<Series> {
  const pair = BINANCE[id];
  if (!pair) throw new Error('no binance pair');
  const [interval, limit] = KLINES[range];
  for (const host of ['https://api.binance.com', 'https://data-api.binance.vision']) {
    try {
      const res = await fetchT(`${host}/api/v3/klines?symbol=${pair}&interval=${interval}&limit=${limit}`);
      if (!res.ok) continue;
      const rows: any[][] = await res.json();
      return rows.map((r) => Number(r[4])); // close prices
    } catch {
      // try next host
    }
  }
  throw new Error('binance unreachable');
}

/** Thins a long series to ~60 points for the chart, always keeping the last one. */
const thin = (all: Series) => {
  const step = Math.max(1, Math.floor(all.length / 60));
  const pts = all.filter((_, i) => i % step === 0);
  if (pts[pts.length - 1] !== all[all.length - 1]) pts.push(all[all.length - 1]);
  return pts;
};

/**
 * One series for a coin + range, shared by every screen:
 * reuses a fresh cache (< FRESH_MS) unless forced, and joins a request that is already running.
 */
function getSeries(id: string, range: Range, force: boolean): Promise<Series | null> {
  const key = `${id}:${range}`;
  if (!force && cache.has(key) && Date.now() - (fetchedAt.get(key) ?? 0) < FRESH_MS) return Promise.resolve(cache.get(key)!);
  const running = inflight.get(key);
  if (running) return running;

  const p = (async () => {
    for (const src of [fromBackend, fromCoinGecko, fromBinance]) {
      try {
        const series = await src(id, range);
        if (series.length) {
          cache.set(key, series);
          fetchedAt.set(key, Date.now());
          return series;
        }
      } catch (e) {
        if (__DEV__) console.warn(`[price ${key}]`, e);
      }
    }
    return cache.get(key) ?? null;
  })().finally(() => inflight.delete(key));

  inflight.set(key, p);
  return p;
}

/** USD price, change, high/low and chart points for a CoinGecko coin id over a range (refreshes every 30s). */
export function usePrice(coingeckoId?: string, range: Range = '1D') {
  const key = `${coingeckoId}:${range}`;
  const [all, setAll] = useState<Series>(() => cache.get(key) ?? []);
  const [error, setError] = useState(false);
  /** When the last successful refresh happened (ms), or null. */
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const fetchLoad = useCallback(async (force: boolean) => {
    if (!coingeckoId) return setError(true);
    const series = await getSeries(coingeckoId, range, force);
    if (series?.length) {
      setAll(series);
      setError(false);
      setUpdatedAt(fetchedAt.get(key) ?? Date.now());
    } else if (!cache.has(key)) {
      setError(true);
    }
  }, [coingeckoId, range, key]);

  /** Pull-to-refresh: always asks the network (still shared with other screens). */
  const load = useCallback(() => fetchLoad(true), [fetchLoad]);

  useEffect(() => {
    setAll(cache.get(key) ?? []);
    fetchLoad(false);
    // Poll only while the app is open on screen; catch up as soon as it comes back.
    const t = setInterval(() => { if (AppState.currentState === 'active') fetchLoad(false); }, POLL_MS);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') fetchLoad(false); });
    return () => { clearInterval(t); sub.remove(); };
  }, [key, fetchLoad]);

  const last = all.length ? all[all.length - 1] : null;
  return {
    price: last,
    change: all.length && last != null ? ((last - all[0]) / all[0]) * 100 : null,
    /** USD difference between the first and last point of the range. */
    changeUsd: all.length && last != null ? last - all[0] : null,
    high: all.length ? Math.max(...all) : null,
    low: all.length ? Math.min(...all) : null,
    points: all.length ? thin(all) : [],
    error,
    updatedAt,
    reload: load,
  };
}
