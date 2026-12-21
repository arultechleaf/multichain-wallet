'use client';
import { CreditCard, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { ChainIcon, TokenIcon } from '../../../components/TokenIcon';
import { Button, Card, ErrorText, Segmented, cx } from '../../../components/ui';
import { CHAINS, getChain } from '../../../constants/chains';
import { api } from '../../../services/api';
import { useAppStore, useChainAddress } from '../../../store';

/** Mainnets Transak can deliver to (same list as the backend's buy module). */
const BUYABLE = ['ethereum', 'bitcoin', 'solana', 'tron', 'polygon', 'bnb', 'avalanche', 'arbitrum', 'optimism', 'base'];
/** Chains where USDT / USDC can be bought too. */
const TOKENS = BUYABLE.filter((id) => id !== 'bitcoin');
const FIATS = ['INR', 'USD', 'AED', 'EUR', 'GBP'] as const;
const QUICK: Record<(typeof FIATS)[number], number[]> = { INR: [1000, 5000, 10000], USD: [50, 100, 250], AED: [200, 500, 1000], EUR: [50, 100, 250], GBP: [50, 100, 250] };

export default function BuyPage() {
  const chainId = useAppStore((s) => s.chainId);
  const setChain = useAppStore((s) => s.setChain);
  const token = useAppStore((s) => s.token);
  const chain = getChain(chainId);
  const address = useChainAddress();
  const [asset, setAsset] = useState<string>(chain.symbol);
  const [fiat, setFiat] = useState<(typeof FIATS)[number]>('INR');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!BUYABLE.includes(chainId)) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <h1 className="text-2xl font-bold">Buy crypto</h1>
        <Card className="space-y-3 text-center">
          <p className="text-sm text-muted">
            {chain.testnet ? `${chain.name} coins are free test coins: get them from a faucet, not with money.` : `Buying is not available on ${chain.name}.`} Pick a network to buy on:
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {BUYABLE.map((id) => <Button key={id} variant="secondary" onClick={() => setChain(id)}>{CHAINS.find((c) => c.id === id)?.name ?? id}</Button>)}
          </div>
        </Card>
      </div>
    );
  }

  const assets = TOKENS.includes(chainId) ? [chain.symbol, 'USDT', 'USDC'] : [chain.symbol];
  const picked = assets.includes(asset) ? asset : chain.symbol;

  const start = async () => {
    setError(null);
    if (!address) return setError('Wallet locked');
    if (!token) return setError('Not signed in to the backend. Open Settings and check the backend status.');
    // Open the tab now, while this click still counts as the user's action; browsers block it after an await.
    const tab = window.open('', '_blank');
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>('/buy/session', {
        body: { chainId, address, asset: picked === chain.symbol ? 'native' : picked, fiatCurrency: fiat, ...(Number(amount) > 0 ? { fiatAmount: Number(amount) } : {}) },
      });
      if (!/^https:\/\/global(-stg)?\.transak\.com\//.test(url)) throw new Error('Unexpected checkout link');
      if (tab) tab.location.href = url; else window.location.href = url;
    } catch (e: any) {
      tab?.close();
      setError(e?.message ?? 'Could not start the purchase');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-bold">Buy crypto</h1>
      <Card className="space-y-4">
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">NETWORK</p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {BUYABLE.map((id) => {
              const c = getChain(id);
              return (
                <button key={id} onClick={() => setChain(id)}
                  className={cx('flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-sm font-semibold', id === chainId ? 'border-primary bg-tint text-primary' : 'border-line')}>
                  <ChainIcon chain={c} size={22} /> {c.name}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">COIN</p>
          <div className="grid grid-cols-3 gap-2">
            {assets.map((a) => (
              <button key={a} onClick={() => setAsset(a)}
                className={cx('flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-sm font-semibold transition', a === picked ? 'border-primary bg-tint text-primary' : 'border-line hover:border-primary')}>
                {a === chain.symbol ? <ChainIcon chain={chain} size={32} /> : <TokenIcon symbol={a} size={32} />}
                {a}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">PAY WITH</p>
          <Segmented value={fiat} options={[...FIATS]} onChange={(f) => { setFiat(f); setAmount(''); }} />
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">AMOUNT ({fiat}, optional)</p>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="Enter on the next page if empty"
            className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-lg outline-none focus:border-primary" />
          <div className="mt-2 flex gap-2">
            {QUICK[fiat].map((q) => (
              <button key={q} onClick={() => setAmount(String(q))}
                className={cx('flex-1 rounded-full border px-3 py-1.5 text-sm font-semibold', amount === String(q) ? 'border-primary bg-tint text-primary' : 'border-line')}>
                {q.toLocaleString()}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-surface p-3 text-xs text-muted">
          <p className="mb-1 font-semibold text-ink">Delivered to your wallet</p>
          <p className="break-all font-mono">{address}</p>
        </div>
        <ErrorText>{error}</ErrorText>
        <Button className="w-full" loading={busy} onClick={start}><CreditCard className="h-4 w-4" /> Buy {picked}{Number(amount) > 0 ? ` with ${Number(amount).toLocaleString()} ${fiat}` : ''}</Button>
        <p className="flex items-start gap-2 text-xs text-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          Payment, identity check (KYC) and fees are handled by Transak, a licensed provider. The coins are sent straight to the address above; this app never holds your money.
        </p>
      </Card>
    </div>
  );
}
