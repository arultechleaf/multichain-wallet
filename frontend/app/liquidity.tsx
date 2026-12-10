import { Feather } from '@expo/vector-icons';
import { formatUnits } from 'ethers';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { type Pool, addLiquidity, getPool, getPools, liquiditySupported, liquidityTokens, matchAmount, removeLiquidity } from '../src/chains/liquidity';
import { DAY, POOL_FEE, type PoolSwap, savedSwaps, volumeSince, weekSwaps } from '../src/chains/poolStats';
import type { Token } from '../src/chains/tokens';
import { Body, Button, Card, Header, Screen } from '../src/components';
import { CoinIcon } from '../src/components/CoinIcon';
import { TokenIcon } from '../src/components/TokenPicker';
import { type Chain, getChain, txLink } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { useBalance } from '../src/hooks/useBalance';
import { authenticate } from '../src/services/biometric';
import { walletService } from '../src/services/wallet.service';
import { useAppStore, useChainAddress } from '../src/store';
import { formatAmount, shortAddress } from '../src/utils/format';
import { isValidAmount } from '../src/utils/validation';

/** Coin kept back for network fees. */
const GAS_RESERVE = 0.002;
const compact = (v: number) => (v === 0 ? '0' : v < 0.0001 ? '<0.0001' : v >= 1 ? formatAmount(String(v), 2) : formatAmount(String(v), 5));
const message = (e: any, fallback: string) => String(e?.shortMessage ?? e?.message ?? fallback).slice(0, 200);

export default function LiquidityScreen() {
  const chain = getChain(useAppStore((s) => s.chainId));
  const setChain = useAppStore((s) => s.setChain);
  const owner = useChainAddress();

  if (!liquiditySupported(chain)) {
    return (
      <Screen>
        <Header title="Liquidity" />
        <Body>Liquidity is available on BNB Testnet only.</Body>
        <Button label="Switch to BNB Testnet" onPress={() => setChain('bnb-testnet')} />
      </Screen>
    );
  }
  return owner ? <Pools key={`${chain.id}:${owner}`} chain={chain} owner={owner} /> : null;
}

interface Entry { token: Token; pool: Pool }
/** Last list per wallet, shown at once when coming back while it refreshes. */
const lastPools = new Map<string, Entry[]>();

/** Overview, pool list and positions; tapping a pool opens the add / remove form. */
function Pools({ chain, owner }: { chain: Chain; owner: string }) {
  const id = `${chain.id}:${owner}`;
  const [entries, setEntries] = useState<Entry[] | null>(() => lastPools.get(id) ?? null);
  const [stats, setStats] = useState<{ swaps: PoolSwap[]; now: number } | null>(null);
  const [statsError, setStatsError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'All pools' | 'My positions'>('All pools');
  const [open, setOpen] = useState<Token | null>(null);

  useEffect(() => {
    if (open) return; // reloads when the form closes, so new positions show up
    let live = true;
    (async () => {
      const list = await getPools(chain, liquidityTokens(chain), owner);
      lastPools.set(id, list);
      if (!live) return;
      setEntries(list);
      setError(null);
      const pools = list.map((e) => e.pool);
      const saved = savedSwaps(chain, pools);
      if (saved) setStats((cur) => cur ?? { swaps: saved, now: Date.now() });
      weekSwaps(chain, pools)
        .then((swaps) => { if (live) { setStats({ swaps, now: Date.now() }); setStatsError(false); } })
        .catch(() => { if (live) setStatsError(true); });
    })().catch((e) => { if (live) setError(message(e, 'Could not load the pools')); });
    return () => { live = false; };
  }, [chain, owner, id, open]);

  if (open) return <Manage chain={chain} owner={owner} initial={open} onBack={() => setOpen(null)} />;

  const coin = (v: bigint) => Number(formatUnits(v, 18));
  const tvl = (entries ?? []).reduce((t, e) => t + coin(e.pool.reserveNative) * 2, 0);
  const week = stats ? volumeSince(stats.swaps, stats.now - 7 * DAY) : null;
  const shown = (entries ?? []).filter((e) => tab === 'All pools' || e.pool.lp > 0n)
    .sort((a, b) => coin(b.pool.reserveNative) - coin(a.pool.reserveNative));

  return (
    <Screen>
      <Header title="Liquidity" />
      <Body>{`${chain.name} · PancakeSwap V2 · test coins, no real value`}</Body>

      <Card>
        <View style={s.tiles}>
          <Tile label="Volume 7D" value={week === null ? '--' : compact(week)} unit={chain.symbol} />
          <Tile label="Fees 7D" value={week === null ? '--' : compact(week * POOL_FEE)} unit={chain.symbol} />
          <Tile label="TVL" value={entries ? compact(tvl) : '--'} unit={chain.symbol} />
        </View>
        <Text style={s.label}>{`Trading volume (${chain.symbol}, per 24 hours)`}</Text>
        {stats ? <Bars swaps={stats.swaps} now={stats.now} symbol={chain.symbol} />
          : <View style={s.chartEmpty}>{statsError ? <Text style={s.small}>Swap history could not be read.</Text> : <ActivityIndicator color={colors.primary} />}</View>}
      </Card>

      <View style={s.chips}>
        {(['All pools', 'My positions'] as const).map((t) => <Chip key={t} label={t} on={t === tab} onPress={() => setTab(t)} />)}
      </View>

      {error ? <Text style={s.error}>{error}</Text> : null}
      {!entries ? (!error && <ActivityIndicator color={colors.primary} />) : !shown.length ? (
        <Body>You have no liquidity yet. Pick a pool in All pools to add some.</Body>
      ) : shown.map(({ token, pool }) => {
        const own = stats?.swaps.filter((x) => x.pair === pool.pair.toLowerCase());
        const v1 = own ? volumeSince(own, stats!.now - DAY) : null;
        const v7 = own ? volumeSince(own, stats!.now - 7 * DAY) : null;
        const locked = coin(pool.reserveNative) * 2;
        return (
          <Pressable key={pool.pair} style={({ pressed }) => [s.pool, pressed && { backgroundColor: colors.surface }]} onPress={() => setOpen(token)}>
            <View style={s.row}>
              <CoinIcon chain={chain} size={32} />
              <View style={{ marginLeft: -16 }}><TokenIcon chain={chain} token={token} size={32} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.strong}>{`${chain.symbol}-${token.symbol}`}</Text>
                <Text style={s.small}>{`V2 · ${POOL_FEE * 100}% · ${shortAddress(pool.pair)}`}</Text>
              </View>
              <Feather name="chevron-right" size={18} color={colors.muted} />
            </View>
            <View style={s.tiles}>
              <Stat label="TVL" value={compact(locked)} />
              <Stat label="24H Vol" value={v1 === null ? '--' : compact(v1)} />
              <Stat label="7D Vol" value={v7 === null ? '--' : compact(v7)} />
              <Stat label="APR" value={v7 === null ? '--' : `${(((v7 * POOL_FEE * (365 / 7)) / locked) * 100).toFixed(2)}%`} />
            </View>
            {pool.lp > 0n ? <Text style={s.yours}>{`Yours: ${compact(coin(pool.myNative))} ${chain.symbol} + ${compact(Number(formatUnits(pool.myToken, token.decimals)))} ${token.symbol}`}</Text> : null}
          </Pressable>
        );
      })}
      <Text style={s.small}>{`Amounts are in ${chain.symbol}, read from the chain. APR is an estimate from the last 7 days of swap fees; it changes and is not guaranteed.`}</Text>
    </Screen>
  );
}

/** Swap volume per rolling 24 hours, oldest first. Tap a bar for its value. */
function Bars({ swaps, now, symbol }: { swaps: PoolSwap[]; now: number; symbol: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const values = Array.from({ length: 7 }, () => 0);
  for (const x of swaps) {
    const i = 6 - Math.floor(Math.max(0, now - x.time) / DAY);
    if (i >= 0) values[i] += x.volume;
  }
  const max = Math.max(...values);
  const day = (i: number) => { const d = new Date(now - (6 - i) * DAY); return `${d.getDate()}/${d.getMonth() + 1}`; };
  return (
    <View>
      <Text style={[s.small, { textAlign: 'right' }]}>
        {picked !== null ? `24 h to ${day(picked)}: ${compact(values[picked])} ${symbol}` : max > 0 ? `Highest ${compact(max)} ${symbol}` : 'No swaps in this period'}
      </Text>
      <View style={s.chart}>
        {values.map((v, i) => (
          <Pressable key={i} style={s.barSlot} accessibilityLabel={`${day(i)}: ${compact(v)} ${symbol}`} onPress={() => setPicked(i === picked ? null : i)}>
            <View style={[s.bar, { height: v > 0 ? Math.max(2, (v / max) * 110) : 0, opacity: picked !== null && picked !== i ? 0.4 : 1 }]} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row' }}>{values.map((_, i) => <Text key={i} style={s.axis}>{day(i)}</Text>)}</View>
    </View>
  );
}

function Manage({ chain, owner, initial, onBack }: { chain: Chain; owner: string; initial: Token; onBack: () => void }) {
  const { balance, refresh } = useBalance();
  const [token, setToken] = useState(initial);
  const [mode, setMode] = useState<'Add' | 'Remove'>('Add');
  const [pool, setPool] = useState<Pool | null>(null);
  const [loading, setLoading] = useState(true);
  const [native, setNative] = useState('');
  const [amount, setAmount] = useState('');
  const [percent, setPercent] = useState(100);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);

  const load = useCallback(async () => setPool(await getPool(chain, token, owner)), [chain, token, owner]);

  useEffect(() => {
    let live = true;
    getPool(chain, token, owner)
      .then((p) => { if (live) setPool(p); })
      .catch((e) => { if (live) setError(message(e, 'Could not load the pool')); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [chain, token, owner]);

  const pick = (t: Token) => {
    if (t.contract === token.contract) return;
    setToken(t); setPool(null); setLoading(true); setNative(''); setAmount(''); setError(null); setDone(null);
  };
  const edit = (side: 'native' | 'token', raw: string) => {
    const v = raw.replace(',', '.').replace(/[^0-9.]/g, '');
    const other = pool && isValidAmount(v, side === 'native' ? 18 : token.decimals) ? matchAmount(pool, token, side, v) : '';
    setNative(side === 'native' ? v : other);
    setAmount(side === 'token' ? v : other);
  };

  const show = (v: bigint, decimals = 18) => formatAmount(formatUnits(v, decimals), 6);
  const valid = isValidAmount(native, 18) && isValidAmount(amount, token.decimals);
  const lowNative = valid && balance !== null && Number(native) + GAS_RESERVE > Number(balance);
  const lowToken = valid && !!pool && Number(amount) > Number(formatUnits(pool.tokenBalance, token.decimals));
  const busy = status !== null;
  const hasShare = !!pool && pool.lp > 0n;

  const run = async (question: string, text: string, send: (seed: Uint8Array) => Promise<{ hash: string; wait: () => Promise<void> }>) => {
    if (busy) return;
    setError(null);
    setDone(null);
    setStatus('Confirm on your phone…');
    try {
      if (!(await authenticate(question))) return;
      setStatus('Approving and sending…');
      const tx = await send(await walletService.getSeed());
      setStatus('Waiting for confirmation…');
      setDone({ hash: tx.hash, text: 'Transaction sent' });
      await tx.wait();
      setDone({ hash: tx.hash, text });
      setNative('');
      setAmount('');
      await Promise.all([load(), refresh()]).catch(() => {});
    } catch (e: any) {
      setError(message(e, 'Transaction failed'));
    } finally {
      setStatus(null);
    }
  };
  const add = () => run(
    `Add ${formatAmount(native)} ${chain.symbol} + ${formatAmount(amount)} ${token.symbol} to the pool`, 'Liquidity added',
    (seed) => addLiquidity(seed, chain, token, native, amount));
  const remove = () => run(
    `Remove ${percent}% of your ${chain.symbol} / ${token.symbol} liquidity`, 'Liquidity removed',
    (seed) => removeLiquidity(seed, chain, token, percent));

  return (
    <Screen>
      <Pressable style={s.row} disabled={busy} onPress={onBack}>
        <Feather name="chevron-left" size={18} color={colors.primary} /><Text style={s.link}>All pools</Text>
      </Pressable>
      <Text style={s.title}>Add or remove liquidity</Text>
      <View style={s.chips}>
        {liquidityTokens(chain).map((t) => <Chip key={t.contract} label={`${chain.symbol} / ${t.symbol}`} on={t.contract === token.contract} disabled={busy} onPress={() => pick(t)} />)}
      </View>

      {loading ? <ActivityIndicator color={colors.primary} /> : !pool ? (
        !error && <Body>{`There is no funded pool for ${chain.symbol} / ${token.symbol}.`}</Body>
      ) : (
        <>
          <Card>
            <Text style={s.label}>Pool</Text>
            <Text style={s.strong}>{`${show(pool.reserveNative)} ${chain.symbol} + ${show(pool.reserveToken, token.decimals)} ${token.symbol}`}</Text>
            <Text style={s.label}>Your share</Text>
            <Text style={s.strong}>{hasShare ? `${show(pool.myNative)} ${chain.symbol} + ${show(pool.myToken, token.decimals)} ${token.symbol}` : 'None yet'}</Text>
          </Card>
          <View style={s.chips}>
            {(['Add', 'Remove'] as const).map((m) => <Chip key={m} label={m} on={m === mode} disabled={busy} onPress={() => setMode(m)} />)}
          </View>

          {mode === 'Add' ? (
            <>
              <AmountCard symbol={chain.symbol} value={native} disabled={busy} balance={balance !== null ? formatAmount(balance) : '--'} onChange={(v) => edit('native', v)} />
              <AmountCard symbol={token.symbol} value={amount} disabled={busy} balance={show(pool.tokenBalance, token.decimals)} onChange={(v) => edit('token', v)} />
              <Text style={s.small}>Both sides are needed, at the pool's current ratio. Up to 1% price change is accepted; anything unused is returned.</Text>
              <Button disabled={busy || !valid || lowNative || lowToken} onPress={add}
                label={status ?? (!valid ? 'Enter an amount' : lowNative ? `Not enough ${chain.symbol} (keep ${GAS_RESERVE} for fees)` : lowToken ? `Not enough ${token.symbol}: swap for some first` : 'Add liquidity')} />
            </>
          ) : (
            <>
              <View style={s.chips}>{[25, 50, 75, 100].map((p) => <Chip key={p} label={`${p}%`} on={p === percent} disabled={busy} onPress={() => setPercent(p)} />)}</View>
              {hasShare ? <Body>{`You get about ${show((pool.myNative * BigInt(percent)) / 100n)} ${chain.symbol} + ${show((pool.myToken * BigInt(percent)) / 100n, token.decimals)} ${token.symbol}`}</Body> : null}
              <Button disabled={busy || !hasShare} onPress={remove} label={status ?? (hasShare ? 'Remove liquidity' : 'No liquidity to remove')} />
            </>
          )}
        </>
      )}

      {error ? <Text style={s.error}>{error}</Text> : null}
      {done ? (
        <Card>
          <Text style={[s.strong, !busy && !error && { color: colors.success }]}>{done.text}</Text>
          <Pressable onPress={() => Linking.openURL(txLink(chain, done.hash))}><Text style={s.link}>View transaction</Text></Pressable>
        </Card>
      ) : null}
    </Screen>
  );
}

const Tile = ({ label, value, unit }: { label: string; value: string; unit: string }) => (
  <View style={s.tile}><Text style={s.small}>{label}</Text><Text style={s.tileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text><Text style={s.small}>{unit}</Text></View>
);
const Stat = ({ label, value }: { label: string; value: string }) => (
  <View style={{ flex: 1 }}><Text style={s.small}>{label}</Text><Text style={s.statValue} numberOfLines={1}>{value}</Text></View>
);
const Chip = ({ label, on, disabled, onPress }: { label: string; on: boolean; disabled?: boolean; onPress: () => void }) => (
  <Pressable style={[s.chip, on && s.chipOn]} disabled={disabled} accessibilityState={{ selected: on }} onPress={onPress}>
    <Text style={[s.chipText, on && { color: colors.primary }]}>{label}</Text>
  </Pressable>
);
const AmountCard = ({ symbol, value, balance, disabled, onChange }: { symbol: string; value: string; balance: string; disabled: boolean; onChange: (v: string) => void }) => (
  <Card>
    <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.label}>{symbol}</Text><Text style={s.label}>{`Balance: ${balance}`}</Text></View>
    <TextInput style={s.amount} placeholder="0" placeholderTextColor={colors.muted} keyboardType="decimal-pad" accessibilityLabel={`${symbol} amount`} editable={!disabled} value={value} onChangeText={onChange} />
  </Card>
);

const s = StyleSheet.create({
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  label: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  small: { color: colors.muted, fontSize: 11 },
  strong: { color: colors.text, fontSize: 14, fontWeight: '700' },
  yours: { color: colors.success, fontSize: 12, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, padding: 10, marginBottom: 6 },
  tileValue: { color: colors.text, fontSize: 16, fontWeight: '800' },
  statValue: { color: colors.text, fontSize: 13, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.tint },
  chipText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  pool: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 14, gap: 10, backgroundColor: colors.card },
  chart: { flexDirection: 'row', height: 112, alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.border, marginTop: 4 },
  chartEmpty: { height: 140, alignItems: 'center', justifyContent: 'center' },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: 22, backgroundColor: colors.primary, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  axis: { flex: 1, textAlign: 'center', color: colors.muted, fontSize: 10, marginTop: 4 },
  amount: { color: colors.text, fontSize: 26, fontWeight: '800', padding: 0 },
});
