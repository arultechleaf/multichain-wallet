'use client';
import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { Sparkline } from '../../../components/charts';
import { TokenIcon } from '../../../components/TokenIcon';
import { Card, Spinner, cx, pct, tone } from '../../../components/ui';
import { getChain } from '../../../constants/chains';
import { useFiat } from '../../../hooks/useFx';
import { useMarkets } from '../../../hooks/useMarkets';
import { useAppStore } from '../../../store';

/** Top 10 coins by 24 h volume (CoinGecko), refreshed every minute. */
export default function Market() {
  const chainId = useAppStore((s) => s.chainId);
  const chain = getChain(chainId);
  const { coins, error, loading, reload } = useMarkets();
  const { price, compact } = useFiat();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold">Token Market</h1>
            <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted">
              {chain.testnet ? 'Testnet' : 'Mainnet'}
            </span>
          </div>
          <p className="text-sm text-muted">Top 10 by 24h trading volume · updates every minute</p>
        </div>
        <button onClick={reload} className="rounded-xl border border-line bg-white p-2.5"><RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} /></button>
      </div>
      {error && <p className="text-sm text-warning">Couldn&apos;t refresh; showing the last prices.</p>}
      {/* Phones: one card per coin with every field */}
      <div className="space-y-2 md:hidden">
        {loading && !coins.length && <div className="flex justify-center p-10"><Spinner /></div>}
        {coins.map((c, i) => (
          <Link key={c.id} href={`/token/${c.id}`} className="block rounded-2xl border border-line bg-white p-3.5">
            <div className="flex items-center gap-3">
              <span className="w-4 text-xs text-muted">{i + 1}</span>
              <TokenIcon symbol={c.symbol} logo={c.image} size={34} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{c.name}</div>
                <div className="text-xs text-muted">{c.symbol}</div>
              </div>
              <Sparkline points={c.spark24h} width={64} height={26} />
              <div className="text-right">
                <div className="num text-sm font-semibold">{price(c.price)}</div>
                <div className={cx('num text-xs', tone(c.change24h))}>{pct(c.change24h)}</div>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-xl bg-surface px-3 py-2 text-[11px]">
              <div><div className="text-muted">1h</div><div className={cx('num font-semibold', tone(c.change1h))}>{pct(c.change1h)}</div></div>
              <div><div className="text-muted">Volume 24h</div><div className="num font-semibold">{compact(c.volume24h)}</div></div>
              <div><div className="text-muted">Market cap</div><div className="num font-semibold">{compact(c.marketCap)}</div></div>
            </div>
          </Link>
        ))}
      </div>

      <Card className="hidden overflow-x-auto p-0 md:block">
        {loading && !coins.length ? <div className="flex justify-center p-10"><Spinner /></div> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-3">#</th><th className="py-3">Coin</th><th className="py-3 text-right">Price</th>
                <th className="py-3 text-right">1h</th><th className="py-3 text-right">24h</th>
                <th className="py-3 text-right">Volume</th><th className="py-3 text-right">Market cap</th>
                <th className="px-4 py-3">24h chart</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {coins.map((c, i) => (
                <tr key={c.id} className="hover:bg-surface">
                  <td className="px-4 py-3 text-muted">{i + 1}</td>
                  <td className="py-3">
                    <Link href={`/token/${c.id}`} className="flex items-center gap-2.5">
                      <TokenIcon symbol={c.symbol} logo={c.image} size={28} />
                      <span><span className="font-semibold">{c.name}</span> <span className="text-muted">{c.symbol}</span></span>
                    </Link>
                  </td>
                  <td className="num py-3 text-right font-semibold">{price(c.price)}</td>
                  <td className={cx('num py-3 text-right', tone(c.change1h))}>{pct(c.change1h)}</td>
                  <td className={cx('num py-3 text-right', tone(c.change24h))}>{pct(c.change24h)}</td>
                  <td className="num py-3 text-right">{compact(c.volume24h)}</td>
                  <td className="num py-3 text-right">{compact(c.marketCap)}</td>
                  <td className="px-4 py-3"><Sparkline points={c.spark24h} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
