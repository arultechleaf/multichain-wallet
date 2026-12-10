'use client';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { AreaChart } from '../../../components/charts';
import { TokenIcon } from '../../../components/TokenIcon';
import { Card, Spinner, cx, pct, tone } from '../../../components/ui';
import { useFiat } from '../../../hooks/useFx';
import { useNativeMarkets } from '../../../hooks/useMarkets';
import { usePrice, type Range } from '../../../hooks/usePrice';

type ChartMode = Range | 'LIVE';
const CHART_MODES: ChartMode[] = ['LIVE', '1H', '1D', '1M', '1Y'];
const RANGE_LABELS: Record<Range, string> = {
  '1H': '1 hour',
  '1D': '1 day',
  '1W': '1 week',
  '1M': '1 month',
  '1Y': '1 year',
};

export default function LiveDataPage() {
  const [selectedId, setSelectedId] = useState('bitcoin');
  const [mode, setMode] = useState<ChartMode>('1Y');
  const { coins, error, loading, updatedAt, reload } = useNativeMarkets();
  const selected = coins.find((coin) => coin.id === selectedId) ?? coins[0];
  const range: Range = mode === 'LIVE' ? '1H' : mode;
  const periodLabel = mode === 'LIVE' ? 'Live · 1 hour' : RANGE_LABELS[range];
  const chart = usePrice(selected?.id, range);
  const { price } = useFiat();
  const chartPoints = selected && chart.points.length ? [...chart.points, selected.price] : chart.points;
  const rangeChange = selected && chart.points[0] > 0
    ? ((selected.price - chart.points[0]) / chart.points[0]) * 100
    : chart.change;
  const rangeLow = selected ? Math.min(chart.low ?? selected.price, selected.price) : chart.low;
  const rangeHigh = selected ? Math.max(chart.high ?? selected.price, selected.price) : chart.high;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">Mainnet Live Data</h1>
            <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted">MAINNET</span>
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-warning">Couldn&apos;t refresh the market list; showing the last available data.</p>}

      <Card className="space-y-3">
        <h2 className="font-semibold">Native mainnet coin prices</h2>
        {loading && !coins.length ? <div className="flex justify-center p-8"><Spinner /></div> : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {coins.map((coin) => (
            <button
              key={coin.id}
              onClick={() => setSelectedId(coin.id)}
              className={cx(
                'flex min-w-0 items-center gap-2 rounded-xl border p-3 text-left',
                selected?.id === coin.id ? 'border-primary bg-tint' : 'border-line hover:bg-surface',
              )}
            >
              <TokenIcon symbol={coin.symbol} logo={coin.image} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{coin.name}</span>
                <span className="block text-xs text-muted">{coin.symbol}</span>
                <span className="num mt-1 block truncate text-sm font-medium">{price(coin.price)}</span>
              </span>
            </button>
          ))}
        </div>
      </Card>

      <Card className="space-y-4">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <TokenIcon symbol={selected.symbol} logo={selected.image} size={40} />
                  <div>
                    <h2 className="font-semibold">{selected.name} ({selected.symbol})</h2>
                    <p className="text-xs text-muted">{periodLabel} price history</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted">Live price</p>
                  <p className="num text-2xl font-bold">{price(selected.price)}</p>
                  <p className={cx('num text-sm font-medium', tone(rangeChange))}>{pct(rangeChange)} over {mode === 'LIVE' ? 'LIVE · 1H' : range}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl bg-surface p-1" role="group" aria-label="Chart time range">
                  {CHART_MODES.map((option) => {
                    const on = mode === option;
                    const live = option === 'LIVE';
                    return (
                      <button
                        key={option}
                        onClick={() => setMode(option)}
                        aria-pressed={on}
                        className={cx(
                          'flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-all',
                          on && live && 'bg-gradient-to-r from-emerald-500 to-green-500 text-white shadow-md shadow-green-500/30',
                          on && !live && 'bg-white text-primary shadow-sm',
                          !on && 'text-muted hover:text-ink',
                        )}
                      >
                        {live && (
                          <span className="relative flex h-2 w-2" aria-hidden="true">
                            {on && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />}
                            <span className={cx('relative inline-flex h-2 w-2 rounded-full', on ? 'bg-white' : 'bg-green-500')} />
                          </span>
                        )}
                        {option}
                      </button>
                    );
                  })}
                </div>
              </div>
              {chartPoints.length ? <AreaChart points={chartPoints} height={260} /> : chart.error ? (
                <p className="py-12 text-center text-sm text-warning">{periodLabel} price history is currently unavailable.</p>
              ) : (
                <div className="flex justify-center py-12"><Spinner /></div>
              )}
              {chartPoints.length > 1 && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-surface p-3">
                    <p className="text-xs text-muted">{mode === 'LIVE' ? 'LIVE low' : `${range} low`}</p>
                    <p className="num mt-1 text-sm font-semibold text-ink">{price(rangeLow)}</p>
                  </div>
                  <div className="rounded-xl bg-surface p-3 text-right">
                    <p className="text-xs text-muted">{mode === 'LIVE' ? 'LIVE high' : `${range} high`}</p>
                    <p className="num mt-1 text-sm font-semibold text-ink">{price(rangeHigh)}</p>
                  </div>
                </div>
              )}
              {updatedAt && <p className="text-right text-xs text-muted">Market quote updated {new Date(updatedAt).toLocaleTimeString()}</p>}
            </>
          ) : (
            <div className="flex justify-center py-12"><Spinner /></div>
          )}
      </Card>
    </div>
  );
}
