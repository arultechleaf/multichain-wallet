'use client';
import { Check, Lock, Plus, Settings } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { lockWallet, openSession } from '../hooks/useSession';
import { walletService } from '../services/wallet.service';
import { useAppStore } from '../store';
import { initials } from '../store/prefs';
import { useWallets } from '../store/wallets';
import { shortAddress } from '../utils/format';
import { cx } from './ui';

/** Avatar button: open wallet, switch wallets, settings, lock. */
export function WalletMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const address = useAppStore((s) => s.address);
  const { wallets, activeId, refresh } = useWallets();

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);

  const switchTo = async (id: string) => {
    setOpen(false);
    if (id === activeId) return;
    walletService.setActive(id);
    refresh();
    await openSession();
  };

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((v) => !v)} title={name}
        className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tint text-xs font-bold text-primary', open && 'ring-2 ring-primary/40')}>
        {initials(name)}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-sm font-bold">{name}</p>
            <p className="font-mono text-xs text-muted">{shortAddress(address)}</p>
          </div>
          {wallets.length > 1 && (
            <div className="max-h-48 overflow-y-auto border-b border-line p-1.5">
              {wallets.map((w) => (
                <button key={w.id} onClick={() => switchTo(w.id)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-surface">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-tint text-[10px] font-bold text-primary">{initials(w.name)}</span>
                  <span className="flex-1 truncate">{w.name}</span>
                  {w.id === activeId && <Check className="h-4 w-4 text-primary" />}
                </button>
              ))}
            </div>
          )}
          <div className="p-1.5 text-sm">
            <Link href="/create" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-surface"><Plus className="h-4 w-4 text-muted" /> Add wallet</Link>
            <Link href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-surface"><Settings className="h-4 w-4 text-muted" /> Settings</Link>
            <button onClick={lockWallet} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-danger hover:bg-red-50"><Lock className="h-4 w-4" /> Lock wallet</button>
          </div>
        </div>
      )}
    </div>
  );
}
