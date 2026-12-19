'use client';
import { ArrowLeftRight, Coins, Vault } from 'lucide-react';
import { useState } from 'react';
import { DAY, type PoolSwap, volumeSince } from '../chains/poolStats';
import { Card, Segmented, Spinner, cx } from './ui';

export const compact = (v: number) =>
  v === 0 ? '0' : v < 0.0001 ? '<0.0001' : v.toLocaleString(undefined, v >= 1000 ? { notation: 'compact', maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 });

const RANGES = { '1D': { bars: 24, size: DAY / 24 }, '1W': { bars: 7, size: DAY } } as const;
type Range = keyof typeof RANGES;

/** Volume / fees / TVL of every pool, with a bar per hour (1D) or per 24 hours (1W). */
export function PoolOverview({ swaps, now, tvl, symbol, error, fee, tracked }: { swaps: PoolSwap[] | null; now: number; tvl: number; symbol: string; error: boolean; fee: number; tracked: boolean }) {
  const [range, setRange] = useState<Range>('1W');
  const [metric, setMetric] = useState<'volume' | 'fees'>('volume');
  const { bars, size } = RANGES[range];
  const total = swaps ? volumeSince(swaps, now - bars * size) : null;
  const factor = metric === 'fees' ? fee : 1;

  const values = Array.from({ length: bars }, () => 0);
  for (const s of swaps ?? []) {
    const i = bars - 1 - Math.floor(Math.max(0, now - s.time) / size);
    if (i >= 0) values[i] += s.volume * factor;
  }

  const figure = (v: number | null) => (v === null ? '--' : `${compact(v)} ${symbol}`);
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Pool overview</h2>
        <Segmented value={range} options={['1D', '1W']} onChange={setRange} />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="grid grid-cols-3 gap-2">
          <Tile icon={ArrowLeftRight} label="Trading volume" value={figure(total)} on={metric === 'volume'} onClick={() => setMetric('volume')} />
          <Tile icon={Coins} label="Fees generated" value={figure(total === null ? null : total * fee)} on={metric === 'fees'} onClick={() => setMetric('fees')} />
          <Tile icon={Vault} label="Total value locked" value={figure(tvl)} />
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">{metric === 'volume' ? 'Trading volume' : 'Fees generated'} <span className="font-normal text-muted">({symbol}, per {range === '1D' ? 'hour' : '24 hours'})</span></p>
          {swaps ? <Bars values={values} now={now} size={size} symbol={symbol} /> : (
            <div className="flex h-40 items-center justify-center text-center text-sm text-muted">{!tracked ? 'Volume is not tracked on this network: a week of swaps is too much to read from a public node.' : error ? 'Swap history could not be read. Refresh to try again.' : <Spinner />}</div>
          )}
        </div>
      </div>
    </Card>
  );
}

function Tile({ icon: Icon, label, value, on, onClick }: { icon: typeof Coins; label: string; value: string; on?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className={cx('grid h-8 w-8 place-items-center rounded-full', on ? 'bg-primary text-white' : 'bg-tint text-primary')}><Icon className="h-4 w-4" /></span>
      <span><span className="block text-xs text-muted">{label}</span><span className="block text-sm font-bold sm:text-base">{value}</span></span>
    </>
  );
  const style = cx('flex min-h-32 flex-col justify-between gap-3 rounded-2xl border p-3 text-left', on ? 'border-primary bg-tint/50' : 'border-line');
  return onClick ? <button onClick={onClick} aria-pressed={on} className={cx(style, 'hover:border-primary')}>{body}</button> : <div className={style}>{body}</div>;
}

function Bars({ values, now, size, symbol }: { values: number[]; now: number; size: number; symbol: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...values);
  const hourly = size < DAY;
  const label = (t: number) => new Date(t).toLocaleString(undefined, hourly ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' });
  const span = (i: number) => {
    const end = now - (values.length - 1 - i) * size;
    const f = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return `${f(end - size)} – ${f(end)}`;
  };
  const every = hourly ? 6 : 1;
  return (
    <div>
      <p className="num h-5 text-right text-xs text-muted">
        {hover !== null ? <>{span(hover)}: <b className="text-ink">{compact(values[hover])} {symbol}</b></> : max > 0 ? `Highest ${compact(max)} ${symbol}` : 'No swaps in this period'}
      </p>
      <div className="flex h-32 items-end border-b border-line" onMouseLeave={() => setHover(null)}>
        {values.map((v, i) => (
          <div key={i} tabIndex={0} role="img" aria-label={`${span(i)}: ${compact(v)} ${symbol}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
            className="flex h-full flex-1 items-end justify-center px-px outline-none">
            <div className={cx('w-full max-w-6 rounded-t bg-primary transition-opacity', hover !== null && hover !== i && 'opacity-40')}
              style={{ height: v > 0 ? `max(2px, ${(v / max) * 100}%)` : 0 }} />
          </div>
        ))}
      </div>
      <div className="flex pt-1 text-[10px] text-muted">
        {values.map((_, i) => (
          <span key={i} className="w-0 flex-1 text-center whitespace-nowrap">{i % every === 0 ? label(now - (values.length - 1 - i) * size) : ''}</span>
        ))}
      </div>
    </div>
  );
}
