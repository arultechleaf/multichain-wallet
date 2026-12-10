'use client';
import { ArrowLeftRight, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { adapterFor } from '../../../../chains';
import { holdings } from '../../../../chains/tokenData';
import { tokenBalances } from '../../../../chains/tokens';
import { AreaChart } from '../../../../components/charts';
import { TokenIcon } from '../../../../components/TokenIcon';
import { Button, Card, Segmented, Spinner, cx, pct, tone } from '../../../../components/ui';
import { CHAINS, Chain, getChain } from '../../../../constants/chains';
import { useFiat } from '../../../../hooks/useFx';
import { useMarketCoin } from '../../../../hooks/useMarkets';
import { RANGES, Range, usePrice } from '../../../../hooks/usePrice';
import { useAppStore } from '../../../../store';
import { usePrefs } from '../../../../store/prefs';

interface Bal { chain: Chain; amount: number }

/** This wallet's balance of a coin: native on matching mainnets, or as a token on the selected network. */
function useCoinBalance(id: string, symbol: string | undefined) {
  const { addresses, chainId } = useAppStore();
  const [rows, setRows] = useState<Bal[] | null>(null);
  useEffect(() => {
    if (!symbol) return;
    let live = true;
    setRows(null);
    (async () => {
      const out: Bal[] = [];
      const natives = CHAINS.filter((c) => !c.testnet && c.coingeckoId === id && addresses[c.id]);
      await Promise.all(natives.map(async (c) => {
        try {
          const b = Number(await adapterFor(c).balance(c, addresses[c.id]));
          if (b > 0 || c.id === chainId) out.push({ chain: c, amount: b });
        } catch { /* skip */ }
      }));
      const cur = getChain(chainId);
      const addr = addresses[cur.id];
      if (addr && !natives.some((c) => c.id === cur.id)) {
        try {
          const [held, known] = await Promise.all([holdings(cur, addr).catch(() => []), tokenBalances(cur, addr).catch(() => [])]);
          const match = held.find((h) => h.token.symbol.toUpperCase() === symbol && h.token.verified)
            ?? known.find((k) => k.token.symbol.toUpperCase() === symbol);
          if (match) out.push({ chain: cur, amount: Number(match.balance) });
        } catch { /* ignore */ }
      }
      if (live) setRows(out.sort((a, b) => b.amount - a.amount));
    })();
    return () => { live = false; };
  }, [id, symbol, chainId, addresses]);
  return rows;
}

export default function TokenPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { coin, loading } = useMarketCoin(id);
  const { price, money, compact } = useFiat();
  const hideBalance = usePrefs((p) => p.hideBalance);
  const { chainId, setChain } = useAppStore();
  const [range, setRange] = useState<Range>('1D');
  const chart = usePrice(id, range);
  // Coins outside the top 10 still get a chart; name falls back to the chain or the id.
  const native = CHAINS.find((c) => !c.testnet && c.coingeckoId === id);
  const symbol = coin?.symbol ?? native?.symbol;
  const balances = useCoinBalance(id, symbol);
  const live = chart.price ?? coin?.price ?? null;
  const total = balances?.reduce((s, b) => s + b.amount, 0) ?? 0;

  const swapTo = () => {
    // Buy it on its own chain when it is a chain coin, else on the current network.
    const target = native?.id ?? chainId;
    if (native && getChain(chainId).testnet) setChain('ethereum');
    router.push(`/swap?${new URLSearchParams({ toChain: target, to: symbol ?? '' })}`);
  };

  if (loading && !coin && !chart.points.length) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-4">
      <Link href="/market" className="inline-flex items-center gap-1 text-sm text-muted hover:text-primary"><ArrowLeft className="h-4 w-4" /> Token Market</Link>
      <div className="flex items-center gap-3">
        <TokenIcon symbol={symbol ?? '?'} logo={coin?.image} size={44} />
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{coin?.name ?? native?.name ?? id}</h1>
          <p className="text-sm text-muted">{symbol}</p>
        </div>
        {symbol && <Button onClick={swapTo}><ArrowLeftRight className="h-4 w-4" /> Swap</Button>}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <p className="num text-3xl font-bold">{price(live)}</p>
          <p className={cx('num text-sm font-medium', tone(chart.change))}>{pct(chart.change)} <span className="text-muted">{range}</span></p>
          <div className="mt-4"><AreaChart points={chart.points} height={220} /></div>
          <div className="mt-3 flex justify-center"><Segmented value={range} options={RANGES} onChange={setRange} /></div>
        </Card>
        <div className="space-y-4">
          <Card>
            <p className="text-sm text-muted">Your balance</p>
            {balances == null ? <Spinner className="mt-2" /> : (
              <>
                <p className="num mt-1 text-xl font-bold">{hideBalance ? '••••' : `${total.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${symbol}`}</p>
                {!hideBalance && <p className="num text-sm text-muted">≈ {money(total * (live ?? 0))}</p>}
                {balances.map((b) => (
                  <div key={b.chain.id} className="mt-2 flex justify-between text-xs text-muted"><span>{b.chain.name}</span><span className="num">{hideBalance ? '••' : b.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}</span></div>
                ))}
              </>
            )}
          </Card>
          <Card className="space-y-2 text-sm">
            <Stat k="High" v={price(chart.high)} />
            <Stat k="Low" v={price(chart.low)} />
            {coin && <Stat k="1h" v={pct(coin.change1h)} c={tone(coin.change1h)} />}
            {coin && <Stat k="24h" v={pct(coin.change24h)} c={tone(coin.change24h)} />}
            {coin && <Stat k="Volume 24h" v={compact(coin.volume24h)} />}
            {coin && <Stat k="Market cap" v={compact(coin.marketCap)} />}
          </Card>
        </div>
      </div>
    </div>
  );
}

const Stat = ({ k, v, c }: { k: string; v: string; c?: string }) => (
  <div className="flex justify-between"><span className="text-muted">{k}</span><span className={cx('num font-medium', c)}>{v}</span></div>
);
