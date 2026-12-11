'use client';
import { ArrowDownLeft, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getChain } from '../constants/chains';
import { Increase, onIncrease } from '../hooks/balanceFeed';
import { useBalance } from '../hooks/useBalance';
import { useAppStore, useChainAddress } from '../store';
import { usePrefs } from '../store/prefs';
import { formatAmount } from '../utils/format';

const SHOW_MS = 8_000;

/** Small message when a balance goes up. Mounted on every page, so it also keeps the balance live everywhere. */
export function BalanceNotice() {
  useBalance();
  const chainId = useAppStore((s) => s.chainId);
  const address = useChainAddress();
  const hidden = usePrefs((s) => s.hideBalance);
  const [notice, setNotice] = useState<Increase | null>(null);

  useEffect(() => onIncrease(setNotice), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [notice]);

  const show = notice && notice.chainId === chainId && notice.address === address;
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-28 z-40 flex justify-center px-4 sm:top-20">
      {show && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 shadow-lg">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-tint text-primary"><ArrowDownLeft className="h-5 w-5" /></span>
          <div className="text-sm">
            <p className="num font-semibold text-ink">{hidden ? `${notice.symbol} balance increased` : `Balance increased by ${formatAmount(notice.amount, 8)} ${notice.symbol}`}</p>
            <p className="text-muted">{getChain(notice.chainId).name}</p>
          </div>
          <button onClick={() => setNotice(null)} aria-label="Close" className="rounded-lg p-1 text-muted hover:bg-surface"><X className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
