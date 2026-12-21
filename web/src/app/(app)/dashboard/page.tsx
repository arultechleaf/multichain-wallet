'use client';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CreditCard, Eye, EyeOff, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { Token } from '../../../chains/tokens';
import { AreaChart } from '../../../components/charts';
import { TokenIcon } from '../../../components/TokenIcon';
import { Card, CopyButton, Segmented, Spinner, cx, pct, tone } from '../../../components/ui';
import { addressLink, getChain } from '../../../constants/chains';
import { useBalance } from '../../../hooks/useBalance';
import { CURRENCIES, useFiat } from '../../../hooks/useFx';
import { useHistory } from '../../../hooks/useHistory';
import { useLivePrices, useLiveTokens } from '../../../hooks/useLiveTokens';
import { useMarkets } from '../../../hooks/useMarkets';
import { RANGES, Range, usePrice } from '../../../hooks/usePrice';
import { useTokens } from '../../../hooks/useTokens';
import { useAppStore, useChainAddress } from '../../../store';
import { usePrefs } from '../../../store/prefs';
import { useActiveWalletName } from '../../../store/wallets';
import { formatAmount, shortAddress } from '../../../utils/format';

export default function Dashboard() {
  const chainId = useAppStore((s) => s.chainId);
  const address = useChainAddress();
  const chain = getChain(chainId);
  const { hideBalance, currency, set: setPref } = usePrefs();
  const { money, value: fiatValue, price: fmtPrice } = useFiat();
  const walletName = useActiveWalletName();
  const { balance, error, loading, refresh } = useBalance();
  const [range, setRange] = useState<Range>('1D');
  const chart = usePrice(chain.coingeckoId, range);
  const spot = usePrice(chain.coingeckoId, '1D');
  const market = useMarkets();
  const liveMarketPrice = market.coins.find((coin) => coin.id === chain.coingeckoId)?.price;
  const currentPrice = liveMarketPrice ?? spot.price ?? chart.price;
  const chartPoints = currentPrice == null || !chart.points.length ? chart.points : [...chart.points, currentPrice];
  const chartChange = currentPrice != null && chart.points[0] > 0
    ? ((currentPrice - chart.points[0]) / chart.points[0]) * 100
    : chart.change;
  const txs = useHistory();
  const tokens = useTokens();
  const live = useLiveTokens(chain, address);

  const tokenRows = useMemo(() => {
    const k = (c: string) => (chain.family === 'evm' ? c.toLowerCase() : c);
    const rows: { token: Token & { logoURI?: string }; balance: string }[] = [];
    const seen = new Set<string>();
    for (const h of live.held) { seen.add(k(h.token.contract)); rows.push(h); }
    for (const t of tokens.items) if (!seen.has(k(t.token.contract))) rows.push(t);
    return rows;
  }, [live.held, tokens.items, chain.family]);
  const tokenPrices = useLivePrices(chain, useMemo(() => tokenRows.map((r) => r.token.contract), [tokenRows]));
  const tokenUsd = (r: { token: Token; balance: string }) => {
    const p = tokenPrices[r.token.contract] ?? r.token.usd;
    return p != null ? Number(r.balance) * p : null;
  };
  const tokensTotal = tokenRows.reduce((s, r) => s + (tokenUsd(r) ?? 0), 0);
  const coinUsd = balance != null && currentPrice != null ? Number(balance) * currentPrice : null;
  const total = coinUsd != null ? coinUsd + tokensTotal : null;
  const hide = (s: string) => (hideBalance ? '••••••' : s);

  const reloadAll = () => { refresh(); tokens.reload(); live.retry(); txs.reload(); market.reload(); chart.reload(); spot.reload(); };
  useEffect(() => { usePrefs.getState().load(); }, []);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Balance */}
        <Card className="min-w-0 bg-gradient-to-br from-primary to-[#8b6dff] text-white lg:col-span-3 border-0">
          <div className="flex items-center justify-between gap-2 text-sm text-white/80">
            <span className="min-w-0 truncate">{walletName} · {chain.name}</span>
            <div className="flex shrink-0 items-center gap-1">
              <div className="mr-1 flex rounded-full bg-white/15 p-0.5">
                {CURRENCIES.map((c) => (
                  <button key={c} onClick={() => setPref({ currency: c })}
                    className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold transition', currency === c ? 'bg-white text-primary' : 'text-white/80 hover:text-white')}>
                    {c}
                  </button>
                ))}
              </div>
              <button onClick={() => setPref({ hideBalance: !hideBalance })} className="rounded-lg p-1.5 hover:bg-white/10">{hideBalance ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              <button onClick={reloadAll} className="rounded-lg p-1.5 hover:bg-white/10"><RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} /></button>
            </div>
          </div>
          <div className="num mt-3 text-4xl font-bold">{total != null ? hide(money(total)) : loading ? '…' : '--'}</div>
          <div className="num mt-1 text-sm text-white/80">
            {balance != null ? hide(`${formatAmount(balance, 8)} ${chain.symbol}`) : error ? 'Network unreachable' : 'Loading…'}
            {tokensTotal > 0 && !hideBalance && ` + ${money(tokensTotal)} in tokens`}
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-mono">{address}</span>
            {address && <CopyButton text={address} className="text-white hover:bg-white/10 hover:text-white" />}
          </div>
          <div className="mt-5 grid grid-cols-4 gap-2">
            {[
              { href: '/send', label: 'Send', icon: ArrowUpRight },
              { href: '/receive', label: 'Receive', icon: ArrowDownLeft },
              { href: '/swap', label: 'Swap', icon: ArrowLeftRight },
              { href: '/buy', label: 'Buy', icon: CreditCard },
            ].map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className="flex flex-col items-center gap-1 rounded-xl bg-white py-3 text-sm font-semibold text-primary hover:bg-tint">
                <Icon className="h-5 w-5" /> {label}
              </Link>
            ))}
          </div>
        </Card>

        {/* Price chart */}
        <Card className="lg:col-span-2">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm text-muted">{chain.symbol} price</p>
                {liveMarketPrice != null && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-success"><span className="h-1.5 w-1.5 rounded-full bg-success" />Live</span>}
                {chain.testnet && <span className="text-[10px] text-muted">Mainnet reference</span>}
              </div>
              <p className="num text-2xl font-bold">{fmtPrice(currentPrice)}</p>
              <p className={cx('num text-sm font-medium', tone(chartChange))}>{pct(chartChange)} <span className="text-muted">{range}</span></p>
              {market.updatedAt && <p className="text-[10px] text-muted">Updated {new Date(market.updatedAt).toLocaleTimeString()}</p>}
            </div>
            {chain.coingeckoId && <Link href={`/token/${chain.coingeckoId}`} className="text-xs font-semibold text-primary">Details</Link>}
          </div>
          <div className="mt-3"><AreaChart points={chartPoints} height={140} /></div>
          <div className="mt-3 flex justify-center"><Segmented value={range} options={RANGES} onChange={setRange} /></div>
        </Card>
      </div>

      {/* Tokens */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold">Your tokens</h2>
          {live.loading && <Spinner className="h-4 w-4" />}
        </div>
        <div className="divide-y divide-line">
          <Row icon={<TokenIcon symbol={chain.symbol} />} name={chain.name} sub={chain.symbol}
            amount={balance != null ? hide(`${formatAmount(balance)} ${chain.symbol}`) : '--'} value={balance != null && !hideBalance ? fiatValue(balance, currentPrice) : ''}
            href={chain.coingeckoId ? `/token/${chain.coingeckoId}` : undefined} />
          {tokenRows.map((r) => (
            <Row key={r.token.contract} icon={<TokenIcon symbol={r.token.symbol} logo={r.token.logoURI} />} name={r.token.name} sub={r.token.symbol}
              amount={hide(`${formatAmount(r.balance)} ${r.token.symbol}`)} value={hideBalance ? '' : (() => { const u = tokenUsd(r); return u != null ? money(u) : ''; })()} />
          ))}
          {!tokenRows.length && !live.loading && <p className="py-3 text-sm text-muted">No tokens on {chain.name} yet.</p>}
          {live.error && <button onClick={live.retry} className="py-2 text-xs font-semibold text-primary">Token list failed to load · Retry</button>}
        </div>
      </Card>

      {/* Recent activity */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold">Recent activity</h2>
          <Link href="/activity" className="text-xs font-semibold text-primary">See all</Link>
        </div>
        {txs.loading && !txs.items.length ? <Spinner /> : !txs.items.length ? (
          <p className="text-sm text-muted">No transactions yet.{address && chain.addressUrl && <> <a className="text-primary" target="_blank" rel="noreferrer" href={addressLink(chain, address)}>View on explorer</a></>}</p>
        ) : (
          <div className="divide-y divide-line">
            {txs.items.slice(0, 5).map((t) => (
              <div key={t.hash} className="flex items-center gap-3 py-2.5 text-sm">
                <span className={cx('flex h-9 w-9 items-center justify-center rounded-full', t.direction === 'in' ? 'bg-green-50 text-success' : 'bg-tint text-primary')}>
                  {t.direction === 'in' ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                </span>
                <div className="flex-1">
                  <div className="font-medium">{t.direction === 'in' ? 'Received' : 'Sent'}</div>
                  <div className="text-xs text-muted">{shortAddress(t.counterparty)}</div>
                </div>
                <div className={cx('num font-semibold', t.direction === 'in' && 'text-success')}>{t.direction === 'in' ? '+' : '-'}{hide(formatAmount(t.amount))} {chain.symbol}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function Row({ icon, name, sub, amount, value, href }: { icon: React.ReactNode; name: string; sub: string; amount: string; value: string; href?: string }) {
  const body = (
    <div className="flex items-center gap-3 py-3">
      {icon}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{name}</div>
        <div className="text-xs text-muted">{sub}</div>
      </div>
      <div className="text-right">
        <div className="num text-sm font-semibold">{amount}</div>
        <div className="num text-xs text-muted">{value}</div>
      </div>
    </div>
  );
  return href ? <Link href={href} className="block hover:bg-surface">{body}</Link> : body;
}
