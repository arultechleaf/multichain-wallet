'use client';
import { ArrowRight, CheckCircle2, RefreshCw, Clock, ExternalLink, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getChain, txLink } from '../constants/chains';
import { useAppStore } from '../store';
import { SwapRecord, useSwapHistory } from '../store/swapHistory';
import { formatAmount } from '../utils/format';
import { ChainIcon, TokenIcon } from './TokenIcon';
import { Card, cx } from './ui';

const STATE = {
  pending: { label: 'Pending', icon: Clock, cls: 'bg-amber-50 text-warning' },
  done: { label: 'Completed', icon: CheckCircle2, cls: 'bg-green-50 text-success' },
  failed: { label: 'Failed', icon: XCircle, cls: 'bg-red-50 text-danger' },
  refunded: { label: 'Refunded', icon: RotateCcw, cls: 'bg-surface text-muted' },
} as const;

/** Filter tabs; "Failed" also holds refunded swaps. */
const FILTERS = {
  all: { label: 'All', empty: 'No swaps yet.', match: () => true },
  pending: { label: 'Pending', empty: 'No pending swaps.', match: (x: SwapRecord) => x.state === 'pending' },
  done: { label: 'Completed', empty: 'No completed swaps yet.', match: (x: SwapRecord) => x.state === 'done' },
  failed: { label: 'Failed', empty: 'No failed swaps.', match: (x: SwapRecord) => x.state === 'failed' || x.state === 'refunded' },
};
type Filter = keyof typeof FILTERS;
const FILTER_IDS = Object.keys(FILTERS) as Filter[];

const ago = (ms: number) => {
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
};

/** Swaps made from this browser by the open wallet; pending ones refresh every 5 s. */
export function SwapHistory({ limit }: { limit?: number }) {
  const owner = useAppStore((s) => s.address);
  const addresses = useAppStore((s) => s.addresses);
  const { items, loading, load, sync, refreshPending, clear, remove } = useSwapHistory();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);

  // Mainnet addresses (EVM is the same on every EVM chain): LI.FI knows swaps made from any device.
  const lookup = useMemo(() => ['ethereum', 'solana', 'bitcoin', 'tron'].map((id) => addresses[id]).filter(Boolean), [addresses]);
  const syncNow = () => { if (owner) sync(lookup, owner); };
  useEffect(() => {
    load();
    syncNow();
    refreshPending();
    const t = setInterval(refreshPending, 5_000);
    const s = setInterval(syncNow, 60_000);
    return () => { clearInterval(t); clearInterval(s); };
  }, [owner, lookup.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = useMemo(() => items.filter((x) => x.owner === owner), [items, owner]);
  const shown = mine.filter(FILTERS[filter].match).slice(0, limit ?? 100);

  return (
    <Card className="p-0!">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
        <h2 className="font-bold">Swap history</h2>
        <div className="flex flex-wrap items-center gap-1">
          <button onClick={() => { syncNow(); refreshPending(); }} title="Refresh" className="rounded-full p-1.5 text-muted hover:bg-surface"><RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} /></button>
          {FILTER_IDS.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={cx('rounded-full px-2.5 py-1 text-xs font-semibold', filter === f ? 'bg-tint text-primary' : 'text-muted hover:bg-surface')}>
              {FILTERS[f].label} <span className="num font-normal">{mine.filter(FILTERS[f].match).length}</span>
            </button>
          ))}
        </div>
      </div>
      {!shown.length ? (
        <p className="px-5 pb-5 text-sm text-muted">{loading ? 'Loading your swaps…' : mine.length ? FILTERS[filter].empty : 'No swaps yet for this wallet. Swaps you make here or in the mobile app will show up.'}</p>
      ) : (
        <div className="divide-y divide-line">
          {shown.map((s) => <Row key={s.hash} s={s} open={open === s.hash} onToggle={() => setOpen(open === s.hash ? null : s.hash)} onRemove={() => remove(s.hash)} />)}
        </div>
      )}
      {mine.length > 0 && !limit && (
        <button onClick={() => owner && confirm('Clear swap history for this wallet? (Only removes the list in this browser.)') && clear(owner)}
          className="flex w-full items-center justify-center gap-1 border-t border-line py-2.5 text-xs text-muted hover:text-danger">
          <Trash2 className="h-3.5 w-3.5" /> Clear history
        </button>
      )}
    </Card>
  );
}

function Row({ s, open, onToggle, onRemove }: { s: SwapRecord; open: boolean; onToggle: () => void; onRemove: () => void }) {
  const from = getChain(s.fromChain);
  const to = getChain(s.toChain);
  const st = STATE[s.state];
  const cross = from.id !== to.id;
  return (
    <div>
      <button onClick={onToggle} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface">
        <span className="relative shrink-0">
          <TokenIcon symbol={s.fromSymbol} logo={s.fromLogo} size={32} />
          <span className="absolute -right-2 -bottom-1 rounded-full ring-2 ring-white"><TokenIcon symbol={s.toSymbol} logo={s.toLogo} size={20} /></span>
        </span>
        <div className="ml-1 min-w-0 flex-1">
          <div className="flex items-center gap-1 text-sm font-semibold">
            {s.fromSymbol} <ArrowRight className="h-3.5 w-3.5 text-muted" /> {s.toSymbol}
          </div>
          <div className="truncate text-xs text-muted">{cross ? `${from.name} → ${to.name}` : from.name} · {ago(s.createdAt)}</div>
        </div>
        <div className="text-right">
          <div className="num text-sm font-semibold">-{formatAmount(s.amount)} {s.fromSymbol}</div>
          <div className={cx('num text-xs', s.state === 'done' ? 'text-success' : 'text-muted')}>{s.state === 'done' ? '+' : '~'}{formatAmount(s.toAmount)} {s.toSymbol}</div>
          <span className={cx('mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold sm:hidden', st.cls)}>{st.label}</span>
        </div>
        <span className={cx('hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline-flex', st.cls)}>
          <st.icon className={cx('h-3 w-3', s.state === 'pending' && 'animate-pulse')} /> {st.label}
        </span>
      </button>
      {open && (
        <div className="space-y-1.5 bg-surface/60 px-5 py-3 text-xs">
          <Line k="Status" v={<span className={cx('rounded-full px-2 py-0.5 font-semibold', st.cls)}>{st.label}</span>} />
          <Line k="Route" v={s.tool} />
          <Line k="Date" v={new Date(s.createdAt).toLocaleString()} />
          {s.message && <Line k="Note" v={s.message} />}
          <Line k="Source tx" v={<TxLink chain={from} hash={s.hash} />} />
          {s.receivingHash && <Line k="Destination tx" v={<TxLink chain={to} hash={s.receivingHash} />} />}
          <div className="flex items-center justify-between pt-1">
            <span className="flex items-center gap-1 text-muted"><ChainIcon chain={from} size={14} /> → <ChainIcon chain={to} size={14} /></span>
            <button onClick={onRemove} className="text-muted hover:text-danger">Remove</button>
          </div>
        </div>
      )}
    </div>
  );
}

const Line = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3"><span className="text-muted">{k}</span><span className="text-right font-medium">{v}</span></div>
);

const TxLink = ({ chain, hash }: { chain: ReturnType<typeof getChain>; hash: string }) =>
  chain.txUrl ? (
    <a href={txLink(chain, hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-primary">
      {hash.slice(0, 8)}…{hash.slice(-6)} <ExternalLink className="h-3 w-3" />
    </a>
  ) : <span className="font-mono">{hash.slice(0, 10)}…</span>;
