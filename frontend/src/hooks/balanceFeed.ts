import { formatUnits, parseUnits } from 'ethers';
import { getChain } from '../constants/chains';
import { chainService } from '../services/chain.service';
import { isVisible, onVisible } from './appVisible';

/**
 * One live coin balance per chain + address, shared by every screen that shows it, so several screens
 * cost one request. While somebody is watching and the app is on screen, it is checked again every few seconds.
 */
const POLL_MS = 10_000;
const SLOW_POLL_MS = 30_000; // Bitcoin (slow blocks, strict public API), and after a failed check
const TIMEOUT_MS = 20_000;

export interface BalanceSnapshot { balance: string | null; error: string | null; loading: boolean }
export const EMPTY: BalanceSnapshot = { balance: null, error: null, loading: false };

/** A balance that went up. `amount` is the difference, in whole coins or tokens. */
export interface Increase { chainId: string; address: string; symbol: string; amount: string }

const increaseListeners = new Set<(i: Increase) => void>();
export const onIncrease = (fn: (i: Increase) => void) => {
  increaseListeners.add(fn);
  return () => { increaseListeners.delete(fn); };
};
export const announceIncrease = (i: Increase) => increaseListeners.forEach((fn) => fn(i));

const withTimeout = <T,>(p: Promise<T>) => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => { t = setTimeout(() => reject(new Error('Timed out')), TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(t));
};

class BalanceFeed {
  snapshot = EMPTY;
  /** Goes up whenever the coin or a token balance changed: tokens and history reload on it. */
  version = 0;
  private last: string | null = null; // last balance read, kept through errors
  private previous: string | null = null; // the one before it
  private listeners = new Set<() => void>();
  private watchers = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopVisible: (() => void) | undefined;
  private request: Promise<void> | null = null;

  constructor(private chainId: string, private address: string) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  /** Keeps the balance up to date until the returned function is called. */
  watch = () => {
    if (++this.watchers === 1) {
      this.stopVisible = onVisible(() => { void this.check(); });
      void this.check(this.snapshot.balance === null);
    }
    return () => {
      if (--this.watchers > 0) return;
      clearTimeout(this.timer);
      this.stopVisible?.();
    };
  };

  /** Pull-to-refresh / refresh button: shows the spinner, and an error if it fails. */
  refresh = () => this.check(true);

  bump = () => { this.version += 1; this.emit(); };

  private emit() { this.listeners.forEach((fn) => fn()); }

  private set(next: Partial<BalanceSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    this.emit();
  }

  private async check(manual = false) {
    if (manual && !this.snapshot.loading) this.set({ loading: true, error: null });
    this.request ??= this.read().finally(() => { this.request = null; });
    await this.request;
  }

  private async read() {
    clearTimeout(this.timer);
    let delay = getChain(this.chainId).family === 'bitcoin' ? SLOW_POLL_MS : POLL_MS;
    try {
      this.apply(await withTimeout(chainService.balance(this.chainId, this.address)));
    } catch (e: any) {
      delay = SLOW_POLL_MS;
      // A failed background check keeps the balance on screen; only a refresh the user asked for reports it.
      if (this.snapshot.loading) {
        console.warn(`[balance ${this.chainId}]`, e);
        this.set({ balance: null, loading: false, error: `Network unreachable: ${e?.shortMessage ?? e?.message ?? String(e)}`.slice(0, 160) });
      }
    }
    this.schedule(delay);
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    if (!this.watchers) return;
    // Off screen: stop asking. Coming back to the app checks at once.
    this.timer = setTimeout(() => { if (isVisible()) void this.check(); }, delay);
  }

  private apply(after: string) {
    const before = this.last;
    const changed = before !== null && before !== after;
    const { symbol, decimals } = getChain(this.chainId);
    // Public nodes can lag a block behind and repeat the old balance after a send: that is not new money.
    const lagging = after === this.previous;
    if (before !== after) { this.previous = before; this.last = after; }
    if (changed) this.version += 1;
    if (changed || this.snapshot.balance !== after || this.snapshot.loading || this.snapshot.error) {
      this.set({ balance: after, loading: false, error: null });
    }
    if (changed && !lagging && parseUnits(after, decimals) > parseUnits(before, decimals)) {
      announceIncrease({ chainId: this.chainId, address: this.address, symbol, amount: formatUnits(parseUnits(after, decimals) - parseUnits(before, decimals), decimals) });
    }
  }
}

const feeds = new Map<string, BalanceFeed>();
export function balanceFeed(chainId: string, address: string) {
  const key = `${chainId}:${address}`;
  let feed = feeds.get(key);
  if (!feed) feeds.set(key, (feed = new BalanceFeed(chainId, address)));
  return feed;
}
