'use client';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CHAINS, Chain, getChain } from '../constants/chains';
import { usePrefs } from '../store/prefs';
import { ChainIcon } from './TokenIcon';
import { cx } from './ui';

/** Network selector: a dropdown under the button, with search and mainnet / testnet groups. */
export function ChainPicker({ value, onChange, chains, compact }: { value: string; onChange: (id: string) => void; chains?: Chain[]; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ top: false, bottom: false });
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setEdge({ top: el.scrollTop > 4, bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 4 });
  };
  // On open: bring the current network into view and set the fades.
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      scroller.current?.querySelector<HTMLElement>('[data-on]')?.scrollIntoView({ block: 'center' });
      onScroll();
    });
  }, [open]);
  const showTestnets = usePrefs((p) => p.showTestnets);
  const c = getChain(value);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  useEffect(() => { if (!open) setQ(''); }, [open]);

  const s = q.trim().toLowerCase();
  const list = (chains ?? CHAINS.filter((x) => showTestnets || !x.testnet || x.id === value))
    .filter((x) => !s || x.name.toLowerCase().includes(s) || x.symbol.toLowerCase().includes(s));
  const pick = (id: string) => { onChange(id); setOpen(false); };

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cx(
          'inline-flex items-center gap-2 rounded-full border bg-white font-semibold transition',
          open ? 'border-primary ring-2 ring-tint' : 'border-line hover:border-primary',
          compact ? 'px-2 py-1 text-xs' : 'py-1.5 pr-2 pl-1.5 text-sm sm:pr-3',
        )}
      >
        <ChainIcon chain={c} size={compact ? 18 : 24} />
        <span className="max-w-[5.5rem] truncate sm:max-w-[6.5rem] xl:max-w-[10rem]">{c.name}</span>
        {c.testnet && <span className="hidden min-[420px]:inline rounded bg-amber-50 px-1.5 text-[10px] font-semibold text-warning uppercase">Test</span>}
        <ChevronDown className={cx('h-4 w-4 text-muted transition', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
          <div className="border-b border-line p-2">
            <div className="flex items-center gap-2 rounded-xl bg-surface px-3">
              <Search className="h-4 w-4 text-muted" />
              <input
                autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search network"
                onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) pick(list[0].id); }}
                className="flex-1 bg-transparent py-2 text-sm outline-none"
              />
            </div>
          </div>
          <div className="relative">
          <div ref={scroller} onScroll={onScroll} className="pc-scroll max-h-[min(60vh,26rem)] overflow-y-scroll p-1.5">
            {(['Mainnets', 'Testnets'] as const).map((group) => {
              const items = list.filter((x) => !!x.testnet === (group === 'Testnets'));
              if (!items.length) return null;
              return (
                <div key={group} className="mb-1">
                  <p className="sticky top-0 z-10 bg-white/95 px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase backdrop-blur">{group}</p>
                  {items.map((x) => (
                    <button key={x.id} data-on={x.id === value || undefined} onClick={() => pick(x.id)}
                      className={cx('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-surface', x.id === value && 'bg-tint')}>
                      <ChainIcon chain={x} size={26} />
                      <span className="flex-1 truncate text-sm font-medium">{x.name}</span>
                      <span className="text-xs text-muted">{x.symbol}</span>
                      {x.id === value && <Check className="h-4 w-4 text-primary" />}
                    </button>
                  ))}
                </div>
              );
            })}
            {!list.length && <p className="px-3 py-4 text-center text-sm text-muted">No network found</p>}
          </div>
          {/* Fades: more above / more below */}
          <div className={cx('pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-white to-transparent transition-opacity', edge.top ? 'opacity-100' : 'opacity-0')} />
          <div className={cx('pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-white to-transparent transition-opacity', edge.bottom ? 'opacity-100' : 'opacity-0')} />
          </div>
        </div>
      )}
    </div>
  );
}
