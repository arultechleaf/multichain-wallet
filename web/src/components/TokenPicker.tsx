'use client';
import { AlertTriangle, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Holding, LiveToken } from '../chains/tokenData';
import type { Token } from '../chains/tokens';
import type { Chain } from '../constants/chains';
import { formatAmount } from '../utils/format';
import { TokenIcon } from './TokenIcon';
import { Spinner, cx } from './ui';

type AnyToken = Token & { logoURI?: string; verified?: boolean };

/**
 * "Select a token" sheet: pinned assets, holdings, then the live list.
 * `selected` is highlighted; `exclude` (the other side of the swap) is shown greyed out.
 */
export function TokenPicker({
  open, onClose, chain, pinned, held, list, loading, error, onRetry, onPick, exclude, selected, balanceOf,
}: {
  open: boolean; onClose: () => void; chain: Chain; pinned: Token[]; held: Holding[]; list: LiveToken[];
  loading: boolean; error: boolean; onRetry: () => void; onPick: (t: AnyToken) => void;
  exclude?: string; selected?: string; balanceOf?: (t: Token) => string | null;
}) {
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!open) return setQ('');
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);

  const key = (c: string) => (chain.family === 'evm' ? c.toLowerCase() : c);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: { t: AnyToken; bal: string | null }[] = [];
    const heldBal = new Map(held.map((h) => [key(h.token.contract), h.balance]));
    const push = (t: AnyToken) => {
      if (seen.has(key(t.contract))) return;
      seen.add(key(t.contract));
      out.push({ t, bal: heldBal.get(key(t.contract)) ?? balanceOf?.(t) ?? null });
    };
    pinned.forEach(push);
    held.forEach((h) => push(h.token));
    list.forEach(push);
    const s = q.trim().toLowerCase();
    return out
      .filter(({ t }) => !s || t.symbol.toLowerCase().includes(s) || t.name.toLowerCase().includes(s) || t.contract.toLowerCase() === s)
      .slice(0, 200);
  }, [pinned, held, list, q, chain.family, balanceOf]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 backdrop-blur-sm sm:items-center" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full flex-col rounded-t-[28px] bg-white/95 shadow-2xl sm:max-w-md sm:rounded-[28px]">
        <div className="flex items-center justify-between px-6 pt-6 pb-4">
          <div>
            <h3 className="text-xl font-bold text-[#0f1b3d]">Select a token</h3>
            <p className="text-xs text-muted">{chain.name}</p>
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-muted hover:bg-surface"><X className="h-5 w-5" /></button>
        </div>
        <div className="px-6 pb-3">
          <div className="flex items-center gap-2 rounded-2xl border border-[#dbe3f5] bg-[#eef3fc] px-4 focus-within:border-primary">
            <Search className="h-4 w-4 text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or symbol"
              className="flex-1 bg-transparent py-3.5 text-base outline-none placeholder:text-[#9aa5bd]" />
          </div>
          {error && <button onClick={onRetry} className="mt-2 w-full rounded-xl bg-red-50 py-2 text-xs text-danger">Live token list failed · Retry</button>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
          {rows.map(({ t, bal }) => {
            const off = exclude !== undefined && key(t.contract) === key(exclude);
            const on = selected !== undefined && key(t.contract) === key(selected);
            return (
              <button key={t.contract} disabled={off} onClick={() => { onPick(t); onClose(); }}
                className={cx('flex w-full items-center gap-4 rounded-2xl px-3 py-3 text-left transition',
                  on ? 'bg-[#e3edfb]' : 'hover:bg-[#f2f6fd]', off && 'cursor-not-allowed opacity-40 hover:bg-transparent')}>
                <span className="rounded-full bg-white p-0.5 shadow-sm"><TokenIcon symbol={t.symbol} logo={t.logoURI} size={36} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-base font-bold text-[#0f1b3d]">
                    {t.symbol}{t.verified === false && <AlertTriangle className="h-3.5 w-3.5 text-warning" />}
                  </div>
                  <div className="truncate text-sm text-[#5b6785]">{t.name}</div>
                </div>
                <span className="num font-mono text-sm text-[#0f1b3d]">{bal != null ? formatAmount(bal) : ''}</span>
              </button>
            );
          })}
          {loading && <div className="flex justify-center py-4"><Spinner /></div>}
          {!loading && !rows.length && <p className="py-6 text-center text-sm text-muted">No tokens found</p>}
        </div>
      </div>
    </div>
  );
}
