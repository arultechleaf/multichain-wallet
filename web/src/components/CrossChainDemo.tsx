'use client';
import { ArrowRight, CheckCircle2, Circle, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CHAINS, type Chain } from '../constants/chains';
import { usePrice } from '../hooks/usePrice';
import { formatAmount } from '../utils/format';
import { isValidAmount } from '../utils/validation';
import { ChainIcon } from './TokenIcon';
import { Button, Card, cx } from './ui';

const STEP_MS = 1500;

/**
 * Shows how a cross-chain swap would look between test networks. Nothing is signed or sent: no bridge
 * supports these testnets. Every state says so, so it can't be mistaken for a real transfer.
 */
export function CrossChainDemo({ chain }: { chain: Chain }) {
  const targets = CHAINS.filter((c) => c.testnet && c.family === 'evm' && c.id !== chain.id);
  const [to, setTo] = useState(targets[0]);
  const [amount, setAmount] = useState('1');
  /** null = not playing; 0-2 = current step; 3 = finished. */
  const [step, setStep] = useState<number | null>(null);
  const { price: fromPrice } = usePrice(chain.coingeckoId);
  const { price: toPrice } = usePrice(to.coingeckoId);

  useEffect(() => {
    if (step === null || step > 2) return;
    const t = setTimeout(() => setStep(step + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [step]);

  const valid = isValidAmount(amount);
  const out = valid && fromPrice && toPrice ? formatAmount(String((Number(amount) * fromPrice) / toPrice), 6) : null;
  const steps = [`Send ${chain.symbol} on ${chain.name}`, 'Bridge moves the value across', `Receive ${to.symbol} on ${to.name}`];
  const playing = step !== null && step < 3;

  return (
    <Card className="space-y-3 border-dashed">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">Cross-chain preview</h2>
        <span className="rounded bg-amber-50 px-2 py-0.5 text-xs font-bold text-warning uppercase">Demo · no real transfer</span>
      </div>
      <p className="text-xs text-muted">No bridge supports these test networks, so your coins do not move. On mainnet this works for real through LI.FI.</p>
      <div className="flex flex-wrap gap-2">
        {targets.map((c) => (
          <button key={c.id} disabled={playing} onClick={() => { setTo(c); setStep(null); }}
            className={cx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold', c.id === to.id ? 'border-primary bg-tint text-primary' : 'border-line')}>
            <ChainIcon chain={c} size={18} /> {c.name}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 rounded-xl bg-surface px-3 py-2">
        <input inputMode="decimal" aria-label={`Demo amount in ${chain.symbol}`} value={amount} disabled={playing}
          onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, '')); setStep(null); }}
          className="num w-20 min-w-0 bg-transparent text-lg font-bold outline-none" />
        <span className="text-sm font-semibold">{chain.symbol}</span>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
        <span className="num min-w-0 flex-1 truncate text-right text-lg font-bold">{out ? `≈ ${out}` : '--'} <span className="text-sm">{to.symbol}</span></span>
      </div>
      <p className="text-xs text-muted">Estimate from mainnet prices, before fees.</p>
      {step !== null && (
        <ol className="space-y-1.5 text-sm">
          {steps.map((text, i) => {
            const Icon = step > i ? CheckCircle2 : step === i ? Loader2 : Circle;
            return <li key={text} className={cx('flex items-center gap-2', step < i && 'text-muted')}><Icon className={cx('h-4 w-4 text-primary', step === i && 'animate-spin')} /> {text}</li>;
          })}
        </ol>
      )}
      {step === 3 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-warning">Demo finished. Nothing was sent and your balances are unchanged.</p>}
      <Button variant="secondary" className="w-full" disabled={!out || playing} onClick={() => setStep(0)}>{playing ? 'Playing demo…' : 'Play demo'}</Button>
    </Card>
  );
}
