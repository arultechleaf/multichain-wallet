'use client';
import { ArrowDownLeft, ArrowUpRight, ExternalLink, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { SwapHistory } from '../../../components/SwapHistory';
import { TokenTransfers } from '../../../components/TokenTransfers';
import { Card, Segmented, Spinner, cx } from '../../../components/ui';
import { addressLink, getChain, txLink } from '../../../constants/chains';
import { useFiat } from '../../../hooks/useFx';
import { useHistory } from '../../../hooks/useHistory';
import { usePrice } from '../../../hooks/usePrice';
import { useAppStore, useChainAddress } from '../../../store';
import { formatAmount, shortAddress } from '../../../utils/format';

export default function Activity() {
  const chainId = useAppStore((s) => s.chainId);
  const chain = getChain(chainId);
  const address = useChainAddress();
  const { items, loading, error, reload, source } = useHistory();
  const { price } = usePrice(chain.coingeckoId);
  const { value } = useFiat();
  const [tab, setTab] = useState<'transfers' | 'tokens' | 'swaps'>('transfers');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Activity</h1>
          <p className="text-sm text-muted">{chain.name}{source === 'backend' && ' · transfers sent from this wallet'}</p>
        </div>
        {tab === 'transfers' && <button onClick={reload} className="rounded-xl border border-line bg-white p-2.5"><RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} /></button>}
      </div>
      <Segmented value={tab === 'transfers' ? 'Transfers' : tab === 'tokens' ? 'Tokens' : 'Swaps'} options={['Transfers', 'Tokens', 'Swaps']} onChange={(v) => setTab(v === 'Swaps' ? 'swaps' : v === 'Tokens' ? 'tokens' : 'transfers')} />
      {tab === 'swaps' ? <SwapHistory /> : tab === 'tokens' ? <TokenTransfers chain={chain} address={address} /> : <>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Card className="p-0!">
        {loading && !items.length ? <div className="flex justify-center p-10"><Spinner /></div> : !items.length ? (
          <p className="p-6 text-sm text-muted">No transactions on {chain.name} yet.</p>
        ) : (
          <div className="divide-y divide-line">
            {items.map((t) => (
              <a key={t.hash} href={chain.txUrl ? txLink(chain, t.hash) : undefined} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-3 hover:bg-surface">
                <span className={cx('flex h-10 w-10 items-center justify-center rounded-full', t.direction === 'in' ? 'bg-green-50 text-success' : 'bg-tint text-primary')}>
                  {t.direction === 'in' ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">
                    {t.direction === 'in' ? 'Received' : 'Sent'}
                    {t.status !== 'confirmed' && <span className={cx('ml-2 rounded px-1.5 py-0.5 text-[10px] uppercase', t.status === 'failed' ? 'bg-red-50 text-danger' : 'bg-amber-50 text-warning')}>{t.status}</span>}
                  </div>
                  <div className="truncate text-xs text-muted">{t.direction === 'in' ? 'From' : 'To'} {shortAddress(t.counterparty)} · {t.timestamp ? new Date(t.timestamp).toLocaleString() : 'pending'}</div>
                </div>
                <div className="text-right">
                  <div className={cx('num text-sm font-semibold', t.direction === 'in' && 'text-success')}>{t.direction === 'in' ? '+' : '-'}{formatAmount(t.amount)} {chain.symbol}</div>
                  <div className="num text-xs text-muted">{value(t.amount, price)}</div>
                </div>
              </a>
            ))}
          </div>
        )}
      </Card>
      {address && chain.addressUrl && (
        <a href={addressLink(chain, address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">Full history on explorer <ExternalLink className="h-4 w-4" /></a>
      )}
      </>}
    </div>
  );
}
