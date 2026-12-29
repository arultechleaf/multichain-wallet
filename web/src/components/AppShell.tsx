'use client';
import { ChartCandlestick, ClockArrowUp, Droplets, RadioTower, ShieldCheck, ShieldAlert, SlidersHorizontal, WalletMinimal } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect } from 'react';
import { lockWallet, resumeSession } from '../hooks/useSession';
import { IDLE_LOCK_MS, touchSession, vault } from '../services/vault';
import { useAppStore } from '../store';
import { useActiveWalletName } from '../store/wallets';
import { AiFab } from './AiChat';
import { BalanceNotice } from './BalanceNotice';
import { ChainPicker } from './ChainPicker';
import { Logo } from './Logo';
import { WalletMenu } from './WalletMenu';
import { PasswordPrompt } from './PasswordPrompt';
import { cx } from './ui';

const NAV = [
  { href: '/dashboard', label: 'Wallet', icon: WalletMinimal },
  { href: '/swap/liquidity', label: 'Liquidity', icon: Droplets },
  { href: '/market', label: 'Token Market', mobileLabel: 'Market', icon: ChartCandlestick },
  { href: '/live-data', label: 'Mainnet Live Data', mobileLabel: 'Live Data', icon: RadioTower },
  { href: '/activity', label: 'Activity', icon: ClockArrowUp },
  { href: '/proofs', label: 'Proofs', icon: ShieldCheck },
  { href: '/approvals', label: 'Approvals', icon: ShieldAlert },
  { href: '/settings', label: 'Settings', icon: SlidersHorizontal },
];

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const { unlocked, chainId, setChain } = useAppStore();
  const name = useActiveWalletName();

  // Guard: only an unlocked wallet sees the app. After a refresh, try the tab's session first.
  useEffect(() => {
    if (unlocked) return;
    let live = true;
    resumeSession().then((ok) => { if (live && !ok) router.replace(vault.exists() ? '/unlock' : '/welcome'); });
    return () => { live = false; };
  }, [unlocked, router]);

  // Auto-lock after inactivity.
  useEffect(() => {
    if (!unlocked) return;
    let t = setTimeout(lock, IDLE_LOCK_MS);
    let saved = 0;
    function lock() {
      lockWallet();
    }
    const bump = () => {
      clearTimeout(t);
      t = setTimeout(lock, IDLE_LOCK_MS);
      // Remember the activity for refreshes, at most every 10 s.
      if (Date.now() - saved > 10_000) { saved = Date.now(); touchSession(); }
    };
    const ev = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    ev.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => { clearTimeout(t); ev.forEach((e) => window.removeEventListener(e, bump)); };
  }, [unlocked]);

  if (!unlocked) return null;
  const matches = (href: string) => path === href || path.startsWith(href + '/');
  // The most specific match wins, so /swap/liquidity doesn't also highlight Swap.
  const active = (href: string) => matches(href) && !NAV.some((n) => n.href.length > href.length && matches(n.href));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        {/* Phones: [logo + name | network | wallet menu], then a full-width menu with labels */}
        <div className="sm:hidden">
          <div className="flex items-center gap-2 px-3 pt-2.5 pb-2">
            <Link href="/dashboard" className="min-w-0 flex-1"><Logo small /></Link>
            <ChainPicker value={chainId} onChange={setChain} />
            <WalletMenu name={name} />
          </div>
          <nav className="grid grid-cols-7 border-t border-line">
            {NAV.map(({ href, label, mobileLabel, icon: Icon }) => (
              <Link key={href} href={href} title={label}
                className={cx('flex flex-col items-center gap-0.5 py-1.5 text-[10px] font-semibold', active(href) ? 'text-primary' : 'text-muted')}>
                <span className={cx('grid h-8 w-10 place-items-center rounded-2xl transition-all', active(href) ? 'bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/40' : 'hover:bg-surface')}><Icon className="h-[18px] w-[18px]" strokeWidth={active(href) ? 2.2 : 1.8} /></span>
                {mobileLabel ?? label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Tablet / desktop: one row [logo | centred menu | controls] */}
        <div className="mx-auto hidden max-w-7xl grid-cols-[auto_1fr_auto] items-center gap-x-3 px-4 py-2.5 sm:grid lg:gap-x-4 lg:px-8">
          <Link href="/dashboard" className="shrink-0"><span className="lg:hidden"><Logo small iconOnly /></span><span className="hidden lg:inline"><Logo small /></span></Link>
          <div className="flex items-center justify-end gap-2 order-last">
            <ChainPicker value={chainId} onChange={setChain} />
            <WalletMenu name={name} />
          </div>
          {/* justify-center-safe: centred when it fits, starts at the left (never clipped) when it doesn't */}
          <nav className="no-scrollbar flex min-w-0 items-center justify-center-safe gap-0.5 overflow-x-auto sm:gap-1">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} title={label}
                className={cx('flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-2 text-sm sm:px-3 font-medium whitespace-nowrap transition',
                  active(href) ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow-md shadow-violet-500/30' : 'text-muted hover:bg-surface hover:text-ink')}>
                <Icon className="h-4 w-4" strokeWidth={active(href) ? 2.2 : 1.8} /> <span className={active(href) ? '' : 'hidden 2xl:inline'}>{label}</span>
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3 pt-4 pb-24 sm:px-4 sm:pt-6 lg:px-8 lg:pb-12">{children}</main>



      <BalanceNotice />
      <PasswordPrompt />
      {path !== '/assistant' && <AiFab />}
    </div>
  );
}
