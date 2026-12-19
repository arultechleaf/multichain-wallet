'use client';
import { ArrowDownLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { API_URL } from '../constants/config';
import { type Chain, txLink } from '../constants/chains';
import { formatAmount, shortAddress } from '../utils/format';
import { Card, Spinner, cx } from './ui';

export interface TokenTx {
  hash: string;
  direction: 'in' | 'out';
  amount: string;
  symbol: string;
  contract: string;
  counterparty: string;
  timestamp: number;
}

/** ERC-20 transfers to/from this wallet (backend: Etherscan / Blockscout / chain logs). */
export function TokenTransfers({ chain, address }: { chain: Chain; address: string | null }) {
  const [items, setItems] = useState<TokenTx[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!address || chain.family !== 'evm') return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/history/${chain.id}/${address}/tokens`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
      setItems(await res.json());
    } catch (e: any) {
      setError(e?.message ?? 'Could not load token transfers');
    } finally {
      setLoading(false);
    }
  }, [chain.id, chain.family, address]);

  useEffect(() => {
    setItems([]);
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  if (chain.family !== 'evm') {
    return <Card><p className="text-sm text-muted">Token transfers (ERC-20) are shown for EVM networks. {chain.name} uses a different token standard.</p></Card>;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Token transfers (ERC-20)</p>
        <button onClick={() => void load()} title="Refresh" className="rounded-lg p-1.5 text-muted hover:bg-surface"><RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} /></button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Card className="p-0!">
        {loading && !items.length ? <div className="flex justify-center p-10"><Spinner /></div> : !items.length ? (
          <p className="p-6 text-sm text-muted">No token transfers on {chain.name}{chain.id === 'bnb-testnet' ? ' in the last few hours' : ''}.</p>
        ) : (
          <div className="divide-y divide-line">
            {items.map((t, i) => (
              <a key={`${t.hash}:${i}`} href={chain.txUrl ? txLink(chain, t.hash) : undefined} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-3 hover:bg-surface">
                <span className={cx('flex h-10 w-10 items-center justify-center rounded-full', t.direction === 'in' ? 'bg-green-50 text-success' : 'bg-tint text-primary')}>
                  {t.direction === 'in' ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">
                    {t.direction === 'in' ? 'Received' : 'Sent'} {t.symbol}
                    <span className="ml-2 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">{shortAddress(t.contract)}</span>
                  </div>
                  <div className="truncate text-xs text-muted">{t.direction === 'in' ? 'From' : 'To'} {shortAddress(t.counterparty)} · {t.timestamp ? new Date(t.timestamp).toLocaleString() : 'pending'}</div>
                </div>
                <div className={cx('num text-right text-sm font-semibold', t.direction === 'in' && 'text-success')}>
                  {t.direction === 'in' ? '+' : '-'}{formatAmount(t.amount)} {t.symbol}
                </div>
              </a>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
