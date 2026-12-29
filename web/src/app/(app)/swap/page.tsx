'use client';
import { ArrowUpDown, CheckCircle2, ChevronDown, Clock, ExternalLink, Loader2, SlidersHorizontal, XCircle } from 'lucide-react';
import { assessTxRisk, simulateTx } from '../../../security/txRisk';
import { TxRiskPanel } from '../../../components/TxRiskPanel';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { getBtcType } from '../../../chains/btcType';
import { SwapQuote, SwapStatus, bridgeRiskText, executeSwap, getSwapQuote, getSwapStatus, isNative, swapAssets, swapDestinations, swapSupported } from '../../../chains/swap';
import { liquiditySupported } from '../../../chains/liquidity';
import type { Token } from '../../../chains/tokens';
import { confirmWithPassword } from '../../../components/PasswordPrompt';
import { CrossChainDemo } from '../../../components/CrossChainDemo';
import { ChainPicker } from '../../../components/ChainPicker';
import { ChainIcon, TokenIcon } from '../../../components/TokenIcon';
import { TokenPicker } from '../../../components/TokenPicker';
import { Button, Card, CopyButton, ErrorText, cx } from '../../../components/ui';
import { Chain, getChain, txLink } from '../../../constants/chains';
import { useBalance } from '../../../hooks/useBalance';
import { useLivePrice, useLiveTokens } from '../../../hooks/useLiveTokens';
import { useTokens } from '../../../hooks/useTokens';
import { walletService } from '../../../services/wallet.service';
import { useAppStore, useChainAddress } from '../../../store';
import { useSwapHistory } from '../../../store/swapHistory';
import { SwapHistory } from '../../../components/SwapHistory';
import { formatAmount } from '../../../utils/format';
import { isValidAmount } from '../../../utils/validation';

const fmt = (v: string) => formatAmount(v, 6);
const minutes = (s?: number) => (!s ? 'under a minute' : `about ${Math.max(1, Math.round(s / 60))} min`);
const SLIPPAGES = [0.005, 0.01, 0.03];
const dollars = (v: number) => `≈ $${v.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
type AnyToken = Token & { logoURI?: string };

export default function SwapPage() {
  return <Suspense><Swap /></Suspense>;
}

function Swap() {
  const params = useSearchParams();
  const chainId = useAppStore((s) => s.chainId);
  const setChain = useAppStore((s) => s.setChain);
  const addresses = useAppStore((s) => s.addresses);
  const chain = getChain(chainId);
  const owner = useChainAddress();
  const { balance: nativeBal } = useBalance();
  const tokens = useTokens();
  const assets = useMemo(() => swapAssets(chain), [chain]);
  const destinations = useMemo(() => swapDestinations(chain), [chain]);

  const [toChain, setToChain] = useState<Chain>(chain);
  const crossChain = toChain.id !== chain.id;
  const receiver = addresses[toChain.id] ?? null;
  const [from, setFrom] = useState<AnyToken>(assets[0]);
  const [to, setTo] = useState<AnyToken | undefined>(assets[1]);
  const [amount, setAmount] = useState('');
  const [slippage, setSlippage] = useState(SLIPPAGES[0]);
  /** Route preference, remembered in this browser. */
  const [order, setOrderState] = useState<'CHEAPEST' | 'FASTEST'>(() => {
    try { return localStorage.getItem('pc.swapOrder') === 'FASTEST' ? 'FASTEST' : 'CHEAPEST'; } catch { return 'CHEAPEST'; }
  });
  const setOrder = (o: 'CHEAPEST' | 'FASTEST') => { setOrderState(o); try { localStorage.setItem('pc.swapOrder', o); } catch {} };
  const [showSettings, setShowSettings] = useState(false);
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);

  const fromLive = useLiveTokens(chain, owner);
  const toLive = useLiveTokens(toChain, receiver);
  const fromPrice = useLivePrice(chain, from?.contract);
  const toPrice = useLivePrice(toChain, to?.contract);
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [riskAck, setRiskAck] = useState(false);
  const [swapSim, setSwapSim] = useState<{ simulation: 'ok' | 'revert' | 'unknown'; simulationDetail?: string; contractCode: 'contract' | 'eoa' | 'unknown' }>({ simulation: 'unknown', contractCode: 'unknown' });
  const [quoting, setQuoting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; quote: SwapQuote } | null>(null);

  useEffect(() => { setToChain(chain); setFrom(assets[0]); setTo(assets[1]); setAmount(''); }, [assets]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickToChain = (c: Chain) => {
    setToChain(c);
    const list = swapAssets(c);
    setTo(c.id === chain.id ? list.find((a) => a.contract !== from.contract) : list[0]);
  };

  // Prefill from the URL (?toChain=bitcoin&to=BTC&fromToken=ETH&amount=0.1), once the live lists load.
  const pTo = params.get('to');
  const pToChain = params.get('toChain');
  const pFrom = params.get('fromToken');
  const pAmount = params.get('amount');
  const [preset, setPreset] = useState(!!pTo);
  useEffect(() => {
    if (!preset || !pTo) return;
    const target = pToChain && destinations.some((c) => c.id === pToChain) ? getChain(pToChain) : chain;
    const sym = pTo.toUpperCase();
    const pinned = swapAssets(target).find((a) => a.symbol.toUpperCase() === sym);
    const liveList = target.id === chain.id ? fromLive.list : toLive.list;
    const found = pinned ?? liveList.find((t) => t.symbol.toUpperCase() === sym && t.verified);
    if (!found && (target.id === chain.id ? fromLive.loading : toLive.loading)) {
      if (target.id !== toChain.id) setToChain(target);
      return;
    }
    setPreset(false);
    const fsym = pFrom?.toUpperCase();
    const payWith = fsym
      ? assets.find((a) => a.symbol.toUpperCase() === fsym)
        ?? fromLive.held.find((h) => h.token.symbol.toUpperCase() === fsym)?.token
        ?? fromLive.list.find((t) => t.symbol.toUpperCase() === fsym && t.verified)
      : undefined;
    if (payWith) setFrom(payWith);
    if (pAmount && /^\d*\.?\d+$/.test(pAmount)) setAmount(pAmount);
    if (!found) return;
    setToChain(target);
    setTo(found);
    const paying = payWith ?? from;
    if (target.id === chain.id && paying.contract === found.contract) setFrom(assets.find((a) => a.contract !== found.contract) ?? assets[0]);
  }, [preset, fromLive.list, toLive.list, fromLive.loading, toLive.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickFrom = (t: AnyToken) => {
    setFrom(t);
    if (!crossChain && to?.contract === t.contract) setTo(assets.find((x) => x.contract !== t.contract));
  };

  const balanceOf = (t: Token) =>
    isNative(t) ? nativeBal
    : fromLive.held.find((h) => h.token.contract.toLowerCase() === t.contract.toLowerCase())?.balance
      ?? tokens.items.find((i) => i.token.contract === t.contract)?.balance
      ?? null;
  const fromBal = from ? balanceOf(from) : null;
  const validAmount = !!from && isValidAmount(amount, from.decimals) && Number(amount) > 0;
  const over = validAmount && fromBal !== null && Number(amount) > Number(fromBal);
  const btcLegacy = chain.family === 'bitcoin' && getBtcType() === 'legacy';
  const request = () => ({ fromChain: chain, toChain, fromAddress: owner!, toAddress: receiver!, from, to: to!, amount, slippage, order });

  useEffect(() => {
    setQuote(null);
    setErr(null);
    if (!owner || !receiver || !to || !validAmount || over || btcLegacy) return;
    let live = true;
    setQuoting(true);
    const t = setTimeout(() => {
      getSwapQuote(request())
        .then((q) => live && setQuote(q))
        .catch((e) => live && setErr(/404|No available quotes|route|Failed to get quote/i.test(String(e?.message)) ? 'No route for this pair or amount' : e?.message ?? 'Quote failed'))
        .finally(() => live && setQuoting(false));
    }, 350);
    return () => { live = false; clearTimeout(t); setQuoting(false); };
  }, [owner, receiver, chainId, toChain, from, to, amount, validAmount, over, btcLegacy, slippage, order]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the shown quote fresh in the background, so pressing Swap can sign immediately.
  useEffect(() => {
    if (!quote || busy) return;
    const t = setTimeout(() => {
      getSwapQuote(request()).then((q) => setQuote((cur) => (cur && cur.amount === q.amount ? q : cur))).catch(() => {});
    }, 20_000);
    return () => clearTimeout(t);
  }, [quote, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = () => {
    if (!to || crossChain) return;
    setFrom(to); setTo(from); setAmount('');
  };

  const swap = async () => {
    if (!quote) return;
    const where = crossChain ? ` on ${toChain.name}` : '';
    if (!(await confirmWithPassword(`Swap ${amount} ${from.symbol} for ~${fmt(quote.toAmount)} ${quote.to.symbol}${where}`))) return setStatus('Cancelled');
    setBusy(true);
    try {
      setStatus(isNative(from) ? 'Swapping…' : 'Approving and swapping…');
      const res = await executeSwap(await walletService.getSeed(), quote, () => getSwapQuote(request()));
      const q = res.quote as SwapQuote & { from: AnyToken; to: AnyToken };
      useSwapHistory.getState().add({
        hash: res.hash, owner: useAppStore.getState().address ?? '', fromChain: q.fromChain.id, toChain: q.toChain.id,
        fromSymbol: q.from.symbol, toSymbol: q.to.symbol, fromLogo: q.from.logoURI, toLogo: q.to.logoURI,
        amount: q.amount, toAmount: q.toAmount, tool: q.tool,
      });
      setDone(res);
      setStatus(null);
    } catch (e: any) {
      setStatus(e?.shortMessage ?? e?.message ?? 'Swap failed');
    } finally {
      setBusy(false);
    }
  };

  if (!swapSupported(chain)) {
    return (
      <Card className="mx-auto max-w-lg space-y-5 text-center">
        <div className="flex flex-col items-center gap-2">
          <ChainIcon chain={chain} size={56} />
          <h1 className="text-xl font-bold">No swaps on {chain.name}</h1>
          <p className="text-sm text-muted">
            No swap service supports this test network: testnet coins have no value, so nobody provides liquidity for them.
            Switch to a network where swapping works:
          </p>
        </div>
        <div className="space-y-2 text-left">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Test swaps</p>
          <SwitchRow c={getChain('sepolia')} note="Uniswap test pools · ETH, WETH, USDC" onPick={setChain} />
            <SwitchRow c={getChain('bnb-testnet')} note="PancakeSwap test pools · tBNB, BUSD, USDT, USDC, CAKE" onPick={setChain} />
          <SwitchRow c={getChain('amoy')} note="1:1 wrap · POL, WPOL" onPick={setChain} />
          <p className="pt-2 text-xs font-semibold tracking-wide text-muted uppercase">Real swaps (mainnet)</p>
          {(chain.family === 'bitcoin' ? ['bitcoin', 'ethereum'] : chain.family === 'solana' ? ['solana', 'ethereum'] : chain.family === 'tron' ? ['tron', 'ethereum'] : ['ethereum', 'bitcoin'])
            .map((id) => <SwitchRow key={id} c={getChain(id)} note="Cross-chain via LI.FI" onPick={setChain} />)}
        </div>
      </Card>
    );
  }
  if (done) {
    return (
      <div className="space-y-6">
        <Submitted done={done} onReturn={() => setDone(null)} />
        <div className="mx-auto max-w-lg"><SwapHistory /></div>
      </div>
    );
  }

  const cta =
    busy ? status ?? 'Swapping…'
    : btcLegacy ? 'Change Bitcoin address type in Receive'
    : !amount ? 'Enter an amount'
    : !validAmount ? 'Invalid amount'
    : over ? `Insufficient ${from.symbol}`
    : quoting ? 'Finding best route…'
    : err ? 'No route available'
    : quote ? `Swap ${from.symbol} → ${quote.to.symbol}`
    : 'Enter an amount';

  const payUsd = validAmount && fromPrice != null ? Number(amount) * fromPrice : null;
  const getUsd = quote && toPrice != null ? Number(quote.toAmount) * toPrice : null;
  const impact = payUsd && getUsd ? ((getUsd - payUsd) / payUsd) * 100 : null;

  const swapTx = (quote?.raw as { transactionRequest?: { to?: string; data?: string; value?: string } } | undefined)?.transactionRequest;
  const swapRisk = quote ? assessTxRisk({
    method: 'eth_sendTransaction', to: swapTx?.to, valueWei: swapTx?.value, data: swapTx?.data,
    chainId: quote.fromChain.chainId, expectedChainId: chain.chainId, isTestnet: !!chain.testnet,
    simulation: swapSim.simulation, simulationDetail: swapSim.simulationDetail, contractCode: swapSim.contractCode,
  }) : null;
  useEffect(() => {
    setRiskAck(false);
    if (!quote || !swapTx?.to) { setSwapSim({ simulation: 'unknown', contractCode: 'unknown' }); return; }
    let cancelled = false;
    simulateTx({ rpcUrl: chain.rpcUrl, to: swapTx.to, valueWei: swapTx.value, data: swapTx.data })
      .then((r) => { if (!cancelled) setSwapSim(r); })
      .catch(() => { if (!cancelled) setSwapSim({ simulation: 'unknown', contractCode: 'unknown' }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.raw]);

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <div className="flex items-center">
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Swap</h1>
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">{chain.name} · {chain.testnet ? 'Testnet' : 'Mainnet'}</p>
        </div>
        {liquiditySupported(chain) && <Link href="/swap/liquidity" className="mr-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-primary hover:border-primary">Liquidity</Link>}
        <button onClick={() => setShowSettings((v) => !v)} className={cx('rounded-xl border p-2.5', showSettings ? 'border-primary bg-tint text-primary' : 'border-line bg-white')}>
          <SlidersHorizontal className="h-4 w-4" />
        </button>
      </div>

      {showSettings && (
        <Card className="space-y-4 py-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase text-muted">Route</p>
            <div className="grid grid-cols-2 gap-2">
              {([['CHEAPEST', 'Best return', 'Most tokens received'], ['FASTEST', 'Fastest', 'Quickest arrival (cross-chain)']] as const).map(([v, label, hint]) => (
                <button key={v} onClick={() => setOrder(v)}
                  className={cx('rounded-xl border px-3 py-2 text-left', order === v ? 'border-primary bg-tint' : 'border-line')}>
                  <div className={cx('text-sm font-semibold', order === v && 'text-primary')}>{label}</div>
                  <div className="text-[11px] text-muted">{hint}</div>
                </button>
              ))}
            </div>
          </div>
          <div>
          <p className="mb-2 text-xs font-semibold uppercase text-muted">Max slippage</p>
          <div className="flex gap-2">
            {SLIPPAGES.map((v) => (
              <button key={v} onClick={() => setSlippage(v)} className={cx('rounded-full border px-3 py-1 text-sm', slippage === v ? 'border-primary bg-tint text-primary' : 'border-line')}>{v * 100}%</button>
            ))}
          </div>
          </div>
        </Card>
      )}

      {/* You pay */}
      <Card>
        <div className="flex items-center justify-between text-xs font-semibold uppercase text-muted">
          <span>You pay</span>
          <button onClick={() => fromBal && setAmount(fromBal)} className="normal-case">Balance: <span className="text-primary">{fromBal != null ? fmt(fromBal) : '--'}</span></button>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
            className="num min-w-0 flex-1 bg-transparent text-3xl font-bold outline-none" />
          <TokenButton t={from} onClick={() => setPicker('from')} />
        </div>
        <p className="num mt-1 text-sm text-muted">{payUsd != null ? dollars(payUsd) : ' '}</p>
      </Card>

      <div className="relative z-10 -my-5 flex justify-center">
        <button onClick={flip} disabled={crossChain} title={crossChain ? 'Flip works for same-chain swaps' : 'Flip'} className="rounded-xl border-4 border-surface bg-white p-2 text-primary transition hover:rotate-180 disabled:text-muted disabled:hover:rotate-0"><ArrowUpDown className="h-4 w-4" /></button>
      </div>

      {/* You get */}
      <Card>
        <div className="text-xs font-semibold uppercase text-muted">You get</div>
        <div className="mt-2 flex items-center gap-3">
          <div className="num min-w-0 flex-1 truncate text-3xl font-bold">
            {quoting ? <Loader2 className="h-7 w-7 animate-spin text-muted" /> : quote ? fmt(quote.toAmount) : <span className="text-muted">0</span>}
          </div>
          {to ? <TokenButton t={to} onClick={() => setPicker('to')} /> : <Button variant="secondary" onClick={() => setPicker('to')}>Select</Button>}
        </div>
        <p className="num mt-1 text-sm text-muted">
          {getUsd != null ? dollars(getUsd) : ' '}
          {impact != null && <span className={cx('ml-1', impact < -3 ? 'text-danger' : 'text-muted')}>({impact >= 0 ? '+' : ''}{impact.toFixed(2)}%)</span>}
        </p>

        {/* Destination network: one selector instead of a wall of chips */}
        <div className="mt-4 rounded-2xl border border-line bg-surface/60 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Receive on</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs">
                {crossChain ? (
                  <><span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-warning">Cross-chain</span>
                    <span className="truncate text-muted">{chain.name} → {toChain.name}</span></>
                ) : (
                  <span className="rounded-full bg-green-50 px-2 py-0.5 font-semibold text-success">Same chain</span>
                )}
              </p>
            </div>
            <ChainPicker value={toChain.id} onChange={(id) => pickToChain(getChain(id))} chains={destinations} />
          </div>
          {receiver && (
            <div className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-xs">
              <ChainIcon chain={toChain} size={18} />
              <span className="text-muted">Delivered to</span>
              <span className="min-w-0 flex-1 truncate font-mono">{receiver}</span>
              <CopyButton text={receiver} />
            </div>
          )}
        </div>
      </Card>

      {quote && (
        <Card className="flex items-center justify-between py-4">
          <span className="flex items-center gap-2 text-sm font-semibold text-muted">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" />
            </span>
            Total
          </span>
          <span className="num text-right">
            <span className="block text-lg font-bold">{fmt(quote.toAmount)} {quote.to.symbol}</span>
            {getUsd != null && <span className="block text-xs text-muted">{dollars(getUsd)}</span>}
          </span>
        </Card>
      )}

      {quote && crossChain && <p className="rounded-xl bg-amber-50 p-3 text-xs text-warning">{bridgeRiskText(quote)}</p>}

      <ErrorText>{err ?? (!busy && status && status !== 'Cancelled' ? status : null)}</ErrorText>
      {swapRisk && <TxRiskPanel risk={swapRisk} acknowledged={riskAck} onAcknowledged={setRiskAck} />}
      <Button className="w-full py-3.5 text-base" loading={busy} disabled={!quote || busy || over || (swapRisk?.level === 'red' && !riskAck)} onClick={swap}>{cta}</Button>

      {chain.testnet && chain.family === 'evm' && <CrossChainDemo key={chain.id} chain={chain} />}

      <div className="pt-4"><SwapHistory /></div>

      <TokenPicker open={picker === 'from'} onClose={() => setPicker(null)} chain={chain} pinned={assets} held={fromLive.held} list={fromLive.list}
        loading={fromLive.loading} error={fromLive.error} onRetry={fromLive.retry} onPick={pickFrom}
        selected={from.contract} exclude={crossChain ? undefined : to?.contract} balanceOf={balanceOf} />
      <TokenPicker open={picker === 'to'} onClose={() => setPicker(null)} chain={toChain} pinned={swapAssets(toChain)} held={toLive.held} list={toLive.list}
        loading={toLive.loading} error={toLive.error} onRetry={toLive.retry} onPick={setTo} exclude={crossChain ? undefined : from.contract} selected={to?.contract}
        balanceOf={crossChain ? undefined : balanceOf} />
    </div>
  );
}

function SwitchRow({ c, note, onPick }: { c: Chain; note: string; onPick: (id: string) => void }) {
  return (
    <button onClick={() => onPick(c.id)} className="flex w-full items-center gap-3 rounded-2xl border border-line px-3 py-2.5 text-left hover:border-primary hover:bg-tint/40">
      <ChainIcon chain={c} size={32} />
      <span className="flex-1">
        <span className="block text-sm font-semibold">{c.name}{c.testnet && <span className="ml-1.5 rounded bg-amber-50 px-1.5 text-[10px] text-warning uppercase">Test</span>}</span>
        <span className="text-xs text-muted">{note}</span>
      </span>
      <span className="text-xs font-semibold text-primary">Switch →</span>
    </button>
  );
}

function TokenButton({ t, onClick }: { t: AnyToken; onClick: () => void }) {
  return (
    <button onClick={onClick} className="inline-flex shrink-0 items-center gap-2 rounded-full border border-line bg-white py-1.5 pr-3 pl-1.5 font-semibold hover:border-primary">
      <TokenIcon symbol={t.symbol} logo={t.logoURI} size={26} /> {t.symbol} <ChevronDown className="h-4 w-4 text-muted" />
    </button>
  );
}

function Submitted({ done, onReturn }: { done: { hash: string; quote: SwapQuote }; onReturn: () => void }) {
  const { hash, quote } = done;
  const cross = quote.fromChain.id !== quote.toChain.id;
  const [st, setSt] = useState<SwapStatus | null>(null);

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await getSwapStatus(quote, hash);
        if (!live) return;
        setSt(r);
        if (r.state !== 'pending') return;
      } catch { /* keep polling */ }
      t = setTimeout(poll, 5_000);
    };
    poll();
    return () => { live = false; clearTimeout(t); };
  }, [quote, hash]);

  const state = st?.state ?? 'pending';
  const Icon = state === 'done' ? CheckCircle2 : state === 'pending' ? Clock : XCircle;
  useEffect(() => {
    if (state !== 'done') return;
    const t = setTimeout(onReturn, 5_000);
    return () => clearTimeout(t);
  }, [state, onReturn]);

  return (
    <Card className="mx-auto max-w-md space-y-4 text-center">
      <Icon className={cx('mx-auto h-14 w-14', state === 'done' ? 'text-success' : state === 'pending' ? 'text-primary' : 'text-danger')} />
      <h1 className="text-xl font-bold">{state === 'done' ? 'Swap complete' : state === 'pending' ? 'Swap submitted' : state === 'refunded' ? 'Refunded' : 'Swap failed'}</h1>
      <p className="text-sm text-muted">
        {quote.amount} {quote.from.symbol} → ~{fmt(quote.toAmount)} {quote.to.symbol}{cross ? ` on ${quote.toChain.name}` : ''}
        {state === 'pending' && cross && <><br />Usually arrives in {minutes(quote.duration)}.</>}
      </p>
      {st?.message && <p className="text-xs text-muted">{st.message}</p>}
      {quote.fromChain.txUrl && <a href={txLink(quote.fromChain, hash)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1 text-sm font-semibold text-primary">Source transaction <ExternalLink className="h-4 w-4" /></a>}
      {st?.receivingHash && quote.toChain.txUrl && <a href={txLink(quote.toChain, st.receivingHash)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1 text-sm font-semibold text-primary">Destination transaction <ExternalLink className="h-4 w-4" /></a>}
      {state === 'done' && <p className="text-xs text-muted">Returning to swap in 5 seconds...</p>}
      {state !== 'pending' && state !== 'done' && <Button variant="secondary" className="w-full" onClick={onReturn}>Back to swap</Button>}
    </Card>
  );
}
