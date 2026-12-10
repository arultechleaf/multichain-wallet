import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface PriceSeries {
  id: string;
  price: number;
  change24h: number;
  /** ~24 hourly USD prices for the last day (empty when only a spot price is known). */
  points: number[];
  source: 'coingecko' | 'coinmarketcap';
}

/** CoinGecko id -> CoinMarketCap symbol. */
const CMC_SYMBOL: Record<string, string> = {
  ethereum: 'ETH',
  bitcoin: 'BTC',
  solana: 'SOL',
  tron: 'TRX',
  binancecoin: 'BNB',
  'polygon-ecosystem-token': 'POL',
  'avalanche-2': 'AVAX',
};

const TTL = 60_000;

/** USD prices with the API keys kept server-side: CoinGecko first, CoinMarketCap as backup, cached 60s. */
@Injectable()
export class PricesService {
  private readonly log = new Logger(PricesService.name);
  private readonly cache = new Map<string, { at: number; data: PriceSeries }>();

  constructor(private readonly config: ConfigService) {}

  async get(id: string, days = 1): Promise<PriceSeries> {
    const key = `${id}:${days}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;
    // CoinMarketCap only gives a spot price + 24h change, so it backs up the 1-day view only.
    const sources = days === 1 ? [() => this.coingecko(id, days), () => this.coinmarketcap(id)] : [() => this.coingecko(id, days)];
    for (const src of sources) {
      try {
        const data = await src();
        this.cache.set(key, { at: Date.now(), data });
        return data;
      } catch (e: any) {
        this.log.warn(`price ${id}: ${e?.message ?? e}`);
      }
    }
    if (hit) return hit.data; // stale beats nothing
    throw new ServiceUnavailableException(`No price for ${id}`);
  }

  private async coingecko(id: string, days: number): Promise<PriceSeries> {
    const key = this.config.get<string>('apiKeys.coingecko');
    const res = await fetch(
      `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
      { headers: key ? { 'x-cg-demo-api-key': key } : {} },
    );
    if (!res.ok) throw new Error(`coingecko HTTP ${res.status}`);
    const json: { prices: [number, number][] } = await res.json();
    const all = json.prices.map((p) => p[1]);
    if (!all.length) throw new Error('coingecko empty');
    const step = Math.max(1, Math.floor(all.length / 60));
    const last = all[all.length - 1];
    return {
      id,
      price: last,
      change24h: ((last - all[0]) / all[0]) * 100,
      points: [...all.filter((_, i) => i % step === 0), last],
      source: 'coingecko',
    };
  }

  private async coinmarketcap(id: string): Promise<PriceSeries> {
    const key = this.config.get<string>('apiKeys.coinmarketcap');
    const symbol = CMC_SYMBOL[id];
    if (!key || !symbol) throw new Error('coinmarketcap not configured for this coin');
    const res = await fetch(
      `https://pro-api.coinmarketcap.com/v2/cryptocurrency/quotes/latest?symbol=${symbol}&convert=USD`,
      { headers: { 'X-CMC_PRO_API_KEY': key, Accept: 'application/json' } },
    );
    if (!res.ok) throw new Error(`coinmarketcap HTTP ${res.status}`);
    const json: any = await res.json();
    const q = json?.data?.[symbol]?.[0]?.quote?.USD;
    if (!q?.price) throw new Error('coinmarketcap empty');
    return { id, price: q.price, change24h: q.percent_change_24h ?? 0, points: [], source: 'coinmarketcap' };
  }
}
