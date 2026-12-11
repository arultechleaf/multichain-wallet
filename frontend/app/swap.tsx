import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getBtcType } from '../src/chains/btcType';
import { SwapQuote, SwapStatus, bridgeRiskText, executeSwap, getSwapQuote, getSwapStatus, isNative, swapAssets, swapDestinations, swapSupported } from '../src/chains/swap';
import { liquiditySupported } from '../src/chains/liquidity';
import type { Token } from '../src/chains/tokens';
import { Body, Button, Header, Screen } from '../src/components';
import { CrossChainDemo } from '../src/components/CrossChainDemo';
import { CoinIcon } from '../src/components/CoinIcon';
import { SentAnimation } from '../src/components/SentAnimation';
import { SwapHistoryList, rememberSwap } from '../src/components/SwapHistoryList';
import { TokenIcon, TokenPicker } from '../src/components/TokenPicker';
import { useLivePrice, useLiveTokens } from '../src/hooks/useLiveTokens';
import { Chain, getChain, txLink } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { useBalance } from '../src/hooks/useBalance';
import { useTokens } from '../src/hooks/useTokens';
import { authenticate } from '../src/services/biometric';
import { walletService } from '../src/services/wallet.service';
import { useAppStore, useChainAddress } from '../src/store';
import { formatAmount } from '../src/utils/format';
import { isValidAmount } from '../src/utils/validation';

const fmt = (v: string) => formatAmount(v, 6);
const minutes = (s?: number) => (!s ? 'under a minute' : `about ${Math.max(1, Math.round(s / 60))} min`);
const short = (a: string) => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a);
const SLIPPAGES = [0.005, 0.01, 0.03];
const dollars = (v: number) => `≈ $${v.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
type AnyToken = Token & { logoURI?: string };

export default function SwapScreen() {
  const chainId = useAppStore((s) => s.chainId);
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
  const [showSettings, setShowSettings] = useState(false);
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);

  // Live data: routable tokens, what the wallet holds, and USD prices of both sides.
  const fromLive = useLiveTokens(chain, owner);
  const toLive = useLiveTokens(toChain, receiver);
  const fromPrice = useLivePrice(chain, from.contract);
  const toPrice = useLivePrice(toChain, to?.contract);
  const [copied, setCopied] = useState(false);
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; quote: SwapQuote } | null>(null);

  useEffect(() => { setToChain(chain); setFrom(assets[0]); setTo(assets[1]); setAmount(''); }, [assets]);

  const pickToChain = (c: Chain) => {
    setToChain(c);
    const list = swapAssets(c);
    // Same chain: first asset that isn't the one being sold. Other chain: its own coin.
    setTo(c.id === chain.id ? list.find((a) => a.contract !== from.contract) : list[0]);
  };

  // Opened from a token screen: preselect what to buy (?toChain=bitcoin&to=BTC). Applied once,
  // after the live list loads, so tokens beyond the built-in ones (e.g. PEPE) can be found.
  const params = useLocalSearchParams<{ to?: string; toChain?: string; fromToken?: string; amount?: string }>();
  const [preset, setPreset] = useState(!!params.to);
  useEffect(() => {
    if (!preset || !params.to) return;
    const target = params.toChain && destinations.some((c) => c.id === params.toChain) ? getChain(params.toChain) : chain;
    const sym = params.to.toUpperCase();
    const pinned = swapAssets(target).find((a) => a.symbol.toUpperCase() === sym);
    const liveList = target.id === chain.id ? fromLive.list : toLive.list;
    const found = pinned ?? liveList.find((t) => t.symbol.toUpperCase() === sym && t.verified);
    if (!found && (target.id === chain.id ? fromLive.loading : toLive.loading)) {
      if (target.id !== toChain.id) setToChain(target); // let that chain's list load
      return;
    }
    setPreset(false);
    // What to pay with (from the AI assistant): coin, built-in token, held token or the live list.
    const fsym = params.fromToken?.toUpperCase();
    const payWith = fsym
      ? assets.find((a) => a.symbol.toUpperCase() === fsym)
        ?? fromLive.held.find((h) => h.token.symbol.toUpperCase() === fsym)?.token
        ?? fromLive.list.find((t) => t.symbol.toUpperCase() === fsym && t.verified)
      : undefined;
    if (payWith) setFrom(payWith);
    if (params.amount && /^\d*\.?\d+$/.test(params.amount)) setAmount(params.amount);
    if (!found) return;
    setToChain(target);
    setTo(found);
    // Same chain and already paying with it: pay with the chain's coin (or a stablecoin) instead.
    const paying = payWith ?? from;
    if (target.id === chain.id && paying.contract === found.contract) setFrom(assets.find((a) => a.contract !== found.contract) ?? assets[0]);
  }, [preset, fromLive.list, toLive.list, fromLive.loading, toLive.loading]);

  const pickFrom = (t: AnyToken) => {
    setFrom(t);
    if (!crossChain && to?.contract === t.contract) setTo(assets.find((x) => x.contract !== t.contract));
  };

  const balanceOf = (t: Token) =>
    isNative(t) ? nativeBal
    : fromLive.held.find((h) => h.token.contract.toLowerCase() === t.contract.toLowerCase())?.balance
      ?? tokens.items.find((i) => i.token.contract === t.contract)?.balance
      ?? null;
  // Quick chips: the coin, known stablecoins, then the biggest holdings.
  const quickFrom: AnyToken[] = useMemo(() => {
    const out: AnyToken[] = [...assets];
    for (const h of fromLive.held) if (out.length < 5 && !out.some((a) => a.contract.toLowerCase() === h.token.contract.toLowerCase())) out.push(h.token);
    if (!out.some((a) => a.contract === from.contract)) out.push(from);
    return out;
  }, [assets, fromLive.held, from]);
  const fromBal = balanceOf(from);
  const validAmount = isValidAmount(amount, from.decimals) && Number(amount) > 0;
  const over = validAmount && fromBal !== null && Number(amount) > Number(fromBal);
  const btcLegacy = chain.family === 'bitcoin' && getBtcType() === 'legacy';

  const request = () => ({ fromChain: chain, toChain, fromAddress: owner!, toAddress: receiver!, from, to: to!, amount, slippage });

  // Live quote (debounced).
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
  }, [owner, receiver, chainId, toChain, from, to, amount, validAmount, over, btcLegacy, slippage]);

  // Keep the shown quote fresh in the background, so pressing Swap can sign immediately.
  useEffect(() => {
    if (!quote || busy) return;
    const t = setTimeout(() => {
      getSwapQuote(request()).then((q) => setQuote((cur) => (cur && cur.amount === q.amount ? q : cur))).catch(() => {});
    }, 20_000);
    return () => clearTimeout(t);
  }, [quote, busy]);

  const flip = () => {
    if (!to || crossChain) return;
    setFrom(to); setTo(from); setAmount('');
  };

  const copy = async () => {
    if (!receiver) return;
    await Clipboard.setStringAsync(receiver);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const swap = async () => {
    if (!quote) return;
    const where = crossChain ? ` on ${toChain.name}` : '';
    if (!(await authenticate(`Swap ${amount} ${from.symbol} for ~${fmt(quote.toAmount)} ${quote.to.symbol}${where}`))) return setStatus('Cancelled');
    setBusy(true);
    try {
      setStatus(isNative(from) ? 'Swapping...' : 'Approving and swapping...');
      // Fresh quote right before signing (after any approval), so the route and price aren't stale.
      const res = await executeSwap(await walletService.getSeed(), quote, () => getSwapQuote(request()));
      const q = res.quote as SwapQuote & { from: AnyToken; to: AnyToken };
      rememberSwap({
        hash: res.hash, fromChain: q.fromChain.id, toChain: q.toChain.id, fromSymbol: q.from.symbol, toSymbol: q.to.symbol,
        fromLogo: q.from.logoURI, toLogo: q.to.logoURI, amount: q.amount, toAmount: q.toAmount, tool: q.tool,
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
      <Screen>
        <Header title="Swap" />
        <View style={{ alignItems: 'center', gap: 8 }}>
          <CoinIcon chain={chain} size={56} />
          <Text style={s.noSwapTitle}>{`No swaps on ${chain.name}`}</Text>
          <Body>No swap service supports this test network: testnet coins have no value, so nobody provides liquidity for them. Switch to a network where swapping works:</Body>
        </View>
        <Text style={s.label}>TEST SWAPS</Text>
        <SwitchRow c={getChain('sepolia')} note="Uniswap test pools · ETH, WETH, USDC" />
          <SwitchRow c={getChain('bnb-testnet')} note="PancakeSwap test pools · tBNB, BUSD, USDT, USDC, CAKE" />
        <SwitchRow c={getChain('amoy')} note="1:1 wrap · POL, WPOL" />
        <Text style={s.label}>REAL SWAPS (MAINNET)</Text>
        {(chain.family === 'bitcoin' ? ['bitcoin', 'ethereum'] : chain.family === 'solana' ? ['solana', 'ethereum'] : chain.family === 'tron' ? ['tron', 'ethereum'] : ['ethereum', 'bitcoin'])
          .map((id) => <SwitchRow key={id} c={getChain(id)} note="Cross-chain via LI.FI" />)}
      </Screen>
    );
  }

  if (done) return <Submitted done={done} onReturn={() => setDone(null)} />;

  const cta =
    busy ? 'Swapping…'
    : btcLegacy ? 'Change Bitcoin address type'
    : !amount ? 'Enter an amount'
    : !validAmount ? 'Invalid amount'
    : over ? `Insufficient ${from.symbol}`
    : quoting ? 'Finding best route…'
    : err ? 'No route available'
    : quote ? `Swap ${from.symbol} → ${quote.to.symbol}`
    : 'Enter an amount';

  return (
    <View style={s.page}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {/* Header */}
        <View style={s.header}>
          <Pressable style={s.iconBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}>
            <Feather name="chevron-left" size={20} color={colors.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Swap</Text>
            <Text style={s.subtitle}>{`${chain.name} · ${chain.testnet ? 'Testnet' : 'Mainnet'}`.toUpperCase()}</Text>
          </View>
          {liquiditySupported(chain) ? (
            <Pressable style={s.iconBtn} accessibilityLabel="Liquidity" onPress={() => router.push('/liquidity')}>
              <Feather name="droplet" size={17} color={colors.primary} />
            </Pressable>
          ) : null}
          <Pressable style={[s.iconBtn, showSettings && s.iconBtnOn]} onPress={() => setShowSettings((v) => !v)}>
            <Feather name="sliders" size={17} color={showSettings ? colors.primary : colors.text} />
          </Pressable>
        </View>

        {showSettings ? (
          <View style={s.card}>
            <Text style={s.label}>MAX SLIPPAGE</Text>
            <View style={s.chips}>
              {SLIPPAGES.map((v) => (
                <Chip key={v} label={`${v * 100}%`} on={slippage === v} onPress={() => setSlippage(v)} />
              ))}
            </View>
          </View>
        ) : null}

        {/* You pay */}
        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.label}>YOU PAY</Text>
            <View style={s.row}>
              <Text style={s.label}>{`BAL ${fromBal === null ? '…' : fmt(fromBal)}`}</Text>
              <Pressable style={s.maxPill} onPress={() => fromBal && setAmount(fmt(String(Number(fromBal) * (isNative(from) ? 0.98 : 1))))}>
                <Text style={s.maxText}>MAX</Text>
              </Pressable>
            </View>
          </View>
          <View style={s.rowBetween}>
            <TextInput
              style={[s.amount, over && { color: colors.danger }]}
              placeholder="0.00"
              placeholderTextColor="#B9B3D6"
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={(v) => setAmount(v.replace(',', '.'))}
            />
            <Pressable style={s.tokenBadge} onPress={() => setPicker('from')}>
              <TokenIcon chain={chain} token={from} />
              <Text style={s.tokenText}>{from.symbol}</Text>
              <Feather name="chevron-down" size={14} color={colors.muted} />
            </Pressable>
          </View>
          {fromPrice != null && validAmount ? <Text style={s.usd}>{dollars(fromPrice * Number(amount))}</Text> : null}
          <View style={s.chips}>
            {quickFrom.map((a) => (
              <Chip key={a.contract} label={a.symbol} on={a.contract === from.contract} onPress={() => pickFrom(a)} />
            ))}
            <Chip label="More" on={false} onPress={() => setPicker('from')} />
          </View>
        </View>

        <Pressable style={[s.flip, crossChain && { opacity: 0.5 }]} onPress={flip} disabled={crossChain}>
          <Feather name="arrow-down" size={18} color={colors.onPrimary} />
        </Pressable>

        {/* You get */}
        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.label}>YOU GET</Text>
            <Text style={s.label}>EST.</Text>
          </View>
          <View style={s.rowBetween}>
            <Text style={[s.amount, !quote && { color: '#B9B3D6' }]} numberOfLines={1}>{quote ? fmt(quote.toAmount) : '0.00'}</Text>
            {quoting ? <ActivityIndicator color={colors.primary} /> : null}
            <Pressable style={s.tokenBadge} onPress={() => setPicker('to')}>
              <TokenIcon chain={toChain} token={to} />
              <Text style={s.tokenText}>{to?.symbol ?? 'Select'}</Text>
              <Feather name="chevron-down" size={14} color={colors.muted} />
            </Pressable>
          </View>
          {toPrice != null && quote ? (
            <Text style={s.usd}>
              {dollars(toPrice * Number(quote.toAmount))}
              {fromPrice != null && validAmount ? <Text style={s.impact}>{`  (${(((toPrice * Number(quote.toAmount)) / (fromPrice * Number(amount)) - 1) * 100).toFixed(2)}%)`}</Text> : null}
            </Text>
          ) : null}

          {/* Route line */}
          <View style={s.row}>
            <View style={[s.dot, { backgroundColor: colors.primary }]} />
            <View style={s.track}><View style={[s.trackFill, { width: quote ? '100%' : quoting ? '55%' : '0%' }]} /></View>
            <View style={[s.dot, { backgroundColor: colors.accent }]} />
            <Text style={s.routeText} numberOfLines={1}>{`${from.symbol} → ${to?.symbol ?? '?'}${quote ? ` · ${quote.tool}` : ''}`}</Text>
          </View>

          {destinations.length > 1 ? (
            <>
              <Text style={s.label}>RECEIVE ON</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chainRow}>
                {destinations.map((c) => {
                  const on = c.id === toChain.id;
                  return (
                    <Pressable key={c.id} style={[s.chainChip, on && s.chainChipOn]} onPress={() => pickToChain(c)}>
                      <CoinIcon chain={c} size={22} />
                      <Text style={[s.chainText, on && { color: colors.accent }]}>{c.name}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          ) : null}

          {receiver ? (
            <View style={s.deliver}>
              <Feather name="shield" size={16} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Text style={s.deliverLabel}>{`Delivered to your ${toChain.name} address`}</Text>
                <Text style={s.deliverAddr}>{short(receiver)}</Text>
              </View>
              <Pressable onPress={copy} hitSlop={10}>
                <Feather name={copied ? 'check' : 'copy'} size={16} color={copied ? colors.success : colors.muted} />
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* Details */}
        {quote ? (
          <View style={s.details}>
            <Line label="RATE" value={`1 ${from.symbol} ≈ ${fmt(String(Number(quote.toAmount) / Number(amount)))} ${quote.to.symbol}`} />
            <Line label="MIN. RECEIVED" value={`${fmt(quote.toAmountMin)} ${quote.to.symbol}`} />
            <Line label="SLIPPAGE" value={`${slippage * 100}%`} />
            {crossChain ? <Line label="ARRIVES IN" value={minutes(quote.duration).toUpperCase()} /> : null}
          </View>
        ) : null}
        <View style={s.details}>
          <Line label="NETWORK FEE" value={quote?.gasUsd != null ? `≈ $${quote.gasUsd.toFixed(2)} · PAID IN ${chain.symbol}` : `PAID IN ${chain.symbol}`} />
        </View>

        {quote && crossChain ? <Text style={s.note}>{bridgeRiskText(quote)}</Text> : null}
        {btcLegacy ? <Text style={s.err}>Swaps need a SegWit or Taproot Bitcoin address. Change the Bitcoin address type to swap.</Text> : null}
        {err ? <Text style={s.err}>{err}</Text> : null}
        {!isNative(from) && quote && (chain.family === 'evm' || chain.family === 'tron') ? <Text style={s.note}>{`First swap of ${from.symbol} also needs a one-time approval (a small network fee).`}</Text> : null}
        {chain.testnet ? <Text style={s.note}>Testnet liquidity is thin; many pairs have no route.</Text> : null}
        {status ? <Text style={s.err}>{status}</Text> : null}

        {chain.testnet && chain.family === 'evm' ? <CrossChainDemo key={chain.id} chain={chain} /> : null}

        <SwapHistoryList />
      </ScrollView>

      <TokenPicker
        visible={picker === 'from'}
        onClose={() => setPicker(null)}
        chain={chain}
        pinned={assets}
        held={fromLive.held}
        list={fromLive.list}
        loading={fromLive.loading}
        error={fromLive.error}
        onRetry={fromLive.retry}
        onPick={pickFrom}
      />
      <TokenPicker
        visible={picker === 'to'}
        onClose={() => setPicker(null)}
        chain={toChain}
        pinned={swapAssets(toChain)}
        held={toLive.held}
        list={toLive.list}
        loading={toLive.loading}
        error={toLive.error}
        onRetry={toLive.retry}
        exclude={crossChain ? undefined : from.contract}
        onPick={setTo}
      />

      <View style={s.footer}>
        <Pressable style={[s.cta, (!quote || busy) && s.ctaOff]} disabled={!quote || busy} onPress={swap}>
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : null}
          <Text style={[s.ctaText, (!quote || busy) && { color: colors.muted }, busy && { color: colors.onPrimary }]}>{cta}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Success screen; for cross-chain routes it follows the swap until the funds arrive. */
/** Switches the app to a network where swaps work. */
function SwitchRow({ c, note }: { c: Chain; note: string }) {
  const setChain = useAppStore((st) => st.setChain);
  return (
    <Pressable style={s.switchRow} onPress={() => setChain(c.id)}>
      <CoinIcon chain={c} size={32} />
      <View style={{ flex: 1 }}>
        <Text style={s.switchName}>{c.name}{c.testnet ? '  · TEST' : ''}</Text>
        <Text style={s.switchNote}>{note}</Text>
      </View>
      <Text style={s.switchGo}>{'Switch →'}</Text>
    </Pressable>
  );
}

function Submitted({ done, onReturn }: { done: { hash: string; quote: SwapQuote }; onReturn: () => void }) {
  const { hash, quote } = done;
  const cross = quote.fromChain.id !== quote.toChain.id;
  const [st, setSt] = useState<SwapStatus | null>(null);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await getSwapStatus(quote, hash);
        if (!live) return;
        setSt(r);
        if (r.state !== 'pending') return;
      } catch { /* not indexed yet */ }
      if (live) timer = setTimeout(tick, 5_000);
    };
    tick();
    return () => { live = false; clearTimeout(timer); };
  }, [quote, hash]);

  useEffect(() => {
    if (st?.state !== 'done') return;
    const timer = setTimeout(onReturn, 5_000);
    return () => clearTimeout(timer);
  }, [st?.state, onReturn]);

  const link = txLink(quote.fromChain, hash);
  const recvLink = st?.receivingHash ? txLink(quote.toChain, st.receivingHash) : '';
  const bad = st?.state === 'failed' || st?.state === 'refunded';
  const terminal = st?.state === 'done' || st?.state === 'failed' || st?.state === 'refunded';
  const label =
    st?.state === 'done' ? (cross ? `Arrived on ${quote.toChain.name}` : 'Swap complete')
    : st?.state === 'failed' ? 'Swap failed'
    : st?.state === 'refunded' ? 'Swap refunded'
    : cross ? `On its way to ${quote.toChain.name} (${minutes(quote.duration)})` : 'Swap submitted';

  return (
    <Screen>
      <Header title="Swapped" />
      <SentAnimation>
        <Text style={[s.okLabel, bad && { color: colors.danger }]}>{label}</Text>
        <Text style={s.big}>{`${quote.amount} ${quote.from.symbol} → ${fmt(quote.toAmount)} ${quote.to.symbol}`}</Text>
        {!terminal ? <ActivityIndicator color={colors.primary} /> : null}
        {st?.state === 'done' ? <Text style={s.hash}>Returning to swap in 5 seconds...</Text> : null}
        {st?.message ? <Text style={s.hash}>{st.message}</Text> : null}
        <Text style={s.hash} selectable>{hash}</Text>
      </SentAnimation>
      {link ? <Button label={`View on ${quote.fromChain.name} explorer`} variant="ghost" onPress={() => Linking.openURL(link)} /> : null}
      {recvLink ? <Button label={`View on ${quote.toChain.name} explorer`} variant="ghost" onPress={() => Linking.openURL(recvLink)} /> : null}
      {terminal && st?.state !== 'done' ? <Button label="Back to swap" onPress={onReturn} /> : null}
    </Screen>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable style={[s.chip, on && s.chipOn]} onPress={onPress}>
      <Text style={[s.chipText, on && { color: colors.onPrimary }]}>{label}</Text>
    </Pressable>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.rowBetween}>
      <Text style={s.label}>{label}</Text>
      <Text style={s.value}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  noSwapTitle: { fontSize: 20, fontWeight: '800', color: colors.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 12, backgroundColor: colors.card },
  switchName: { fontSize: 15, fontWeight: '700', color: colors.text },
  switchNote: { fontSize: 12, color: colors.muted },
  switchGo: { fontSize: 13, fontWeight: '700', color: colors.primary },
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, paddingTop: 48, gap: 12, paddingBottom: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  iconBtnOn: { backgroundColor: colors.tint, borderColor: colors.primary },
  title: { color: colors.text, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  card: { backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  label: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  maxPill: { backgroundColor: colors.tint, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  maxText: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  usd: { color: colors.muted, fontSize: 13, fontWeight: '600', marginTop: -6 },
  impact: { color: colors.muted, fontSize: 12 },
  amount: { color: colors.text, fontSize: 34, fontWeight: '700', paddingVertical: 0, flex: 1 },
  tokenBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, paddingLeft: 4, paddingRight: 12, paddingVertical: 4 },
  tokenText: { color: colors.text, fontWeight: '800', fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  flip: { alignSelf: 'center', width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, borderWidth: 4, borderColor: colors.background, alignItems: 'center', justifyContent: 'center', marginVertical: -22, zIndex: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  track: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  trackFill: { height: 3, backgroundColor: colors.accent },
  routeText: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.5, maxWidth: '45%' },
  chainRow: { gap: 8 },
  chainChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingLeft: 5, paddingRight: 12, paddingVertical: 5 },
  chainChipOn: { borderColor: colors.accent, backgroundColor: '#E6F7F6' },
  chainText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  deliver: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12 },
  deliverLabel: { color: colors.muted, fontSize: 11 },
  deliverAddr: { color: colors.text, fontSize: 13, fontWeight: '700', fontFamily: 'monospace' },
  details: { paddingHorizontal: 4, gap: 8 },
  value: { color: colors.text, fontSize: 11, fontWeight: '800', letterSpacing: 0.5, flexShrink: 1, textAlign: 'right' },
  err: { color: colors.danger, fontSize: 13, paddingHorizontal: 4 },
  note: { color: colors.muted, fontSize: 12, paddingHorizontal: 4 },
  footer: { padding: 16, paddingBottom: 28, backgroundColor: colors.background },
  cta: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 16, paddingVertical: 16 },
  ctaOff: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  ctaText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
  okLabel: { color: colors.success, fontSize: 13, fontWeight: '700' },
  big: { color: colors.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  hash: { color: colors.muted, fontSize: 12, textAlign: 'center' },
});
