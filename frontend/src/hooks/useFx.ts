import { useEffect, useState } from 'react';
import { usePrefs } from '../store/prefs';

export type Currency = 'USD' | 'INR' | 'AED';
export const CURRENCIES: Currency[] = ['INR', 'USD', 'AED'];

/** AED shows the number only (no prefix), as requested. */
const SYMBOL: Record<Currency, string> = { USD: '$', INR: '₹', AED: '' };
const LOCALE: Record<Currency, string> = { USD: 'en-US', INR: 'en-IN', AED: 'en-AE' };

/** Fallback USD rates, used until (or if) the live fetch fails. AED is pegged at 3.6725. */
let rates: Record<Currency, number> = { USD: 1, INR: 84, AED: 3.6725 };
let fetchedAt = 0;

let inflight: Promise<Record<Currency, number>> | null = null;

/** Shared by every screen: one request at a time, reused for 30 minutes. */
function loadRates() {
  if (Date.now() - fetchedAt < 30 * 60_000) return Promise.resolve(rates);
  if (!inflight) inflight = fetchRates().finally(() => { inflight = null; });
  return inflight;
}

async function fetchRates() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctrl.signal });
    if (res.ok) {
      const json: { rates?: Record<string, number> } = await res.json();
      if (json.rates?.INR && json.rates?.AED) {
        rates = { USD: 1, INR: json.rates.INR, AED: json.rates.AED };
        fetchedAt = Date.now();
      }
    }
  } catch {
    // keep fallback / last good rates
  } finally {
    clearTimeout(timer);
  }
  return rates;
}

/** useFx for the currency saved in Settings / dashboard. */
export function useFiat() {
  const currency = usePrefs((p) => p.currency);
  return { currency, ...useFx(currency) };
}

/** Converts USD values to the chosen currency and formats them. */
export function useFx(currency: Currency) {
  const [r, setR] = useState(rates);
  useEffect(() => {
    let live = true;
    const run = () => loadRates().then((x) => live && setR({ ...x }));
    run();
    const t = setInterval(run, 30 * 60_000);
    return () => { live = false; clearInterval(t); };
  }, []);

  const rate = r[currency];
  const money = (usd: number | null | undefined) => {
    if (usd == null || !Number.isFinite(usd)) return '--';
    const v = usd * rate;
    return `${SYMBOL[currency]}${v.toLocaleString(LOCALE[currency], { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  /** amount × USD price in the chosen currency; '' when unknown. */
  const value = (amount: string | number, usdPrice: number | null | undefined) => {
    const n = Number(amount);
    if (usdPrice == null || !Number.isFinite(n) || n <= 0) return '';
    const v = n * usdPrice * rate;
    if (v < 0.01) return `<${SYMBOL[currency]}0.01`;
    return money(n * usdPrice);
  };
  /** A unit price: more decimals when small (e.g. ₹0.0003105, $0.99954), 2 when large. */
  const price = (usd: number | null | undefined) => {
    if (usd == null || !Number.isFinite(usd)) return '--';
    const v = usd * rate;
    // Below 1: keep 4 significant digits (0.0000036900 -> 0.000003690).
    const digits = v >= 1000 ? 2 : v >= 1 ? 4 : v > 0 ? Math.min(12, -Math.floor(Math.log10(v)) + 3) : 2;
    const text = v.toLocaleString(LOCALE[currency], { minimumFractionDigits: 2, maximumFractionDigits: digits });
    return `${SYMBOL[currency]}${text}`;
  };
  /** Large amounts in short form: $2.38B, ₹943.69M. */
  const compact = (usd: number | null | undefined) => {
    if (usd == null || !Number.isFinite(usd)) return '--';
    const v = usd * rate;
    const [d, u] = v >= 1e12 ? [1e12, 'T'] : v >= 1e9 ? [1e9, 'B'] : v >= 1e6 ? [1e6, 'M'] : v >= 1e3 ? [1e3, 'K'] : [1, ''];
    return `${SYMBOL[currency]}${(v / d).toFixed(2)}${u}`;
  };
  return { rate, money, value, price, compact };
}
