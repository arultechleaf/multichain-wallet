import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import { adapterFor } from '../../src/chains';
import { holdings } from '../../src/chains/tokenData';
import { tokenBalances } from '../../src/chains/tokens';
import { Header, Screen } from '../../src/components';
import { MiniSpark } from '../../src/components/MarketList';
import { CHAINS, Chain, getChain } from '../../src/constants/chains';
import { colors } from '../../src/constants/theme';
import { useFiat } from '../../src/hooks/useFx';
import { useMarketCoin } from '../../src/hooks/useMarkets';
import { RANGES, Range, usePrice } from '../../src/hooks/usePrice';
import { useAppStore } from '../../src/store';
import { usePrefs } from '../../src/store/prefs';

const pct = (v: number | null | undefined) => (v == null ? '--' : `${v >= 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(2)}%`);
const tone = (v: number | null | undefined) => (v == null ? colors.muted : v >= 0 ? colors.success : colors.danger);

interface Bal { chain: Chain; amount: number }

/** This wallet's balance of a coin: as the native coin of matching mainnets, or as a token on the selected network. */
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
        } catch { /* skip unreachable chain */ }
      }));
      // As a token on the selected network (USDT, USDC, PEPE on Ethereum, …).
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
  }, [id, symbol, chainId]);

  return rows;
}

export default function TokenScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { coin, loading } = useMarketCoin(id);
  const { price, money, compact } = useFiat();
  const hideBalance = usePrefs((p) => p.hideBalance);
  const chainId = useAppStore((s) => s.chainId);
  const [range, setRange] = useState<Range>('1D');
  const chart = usePrice(id, range);
  const balances = useCoinBalance(id, coin?.symbol);

  if (!coin) {
    return (
      <Screen>
        <Header title="Token" />
        {loading ? <ActivityIndicator color={colors.primary} /> : <Text style={s.small}>This token is no longer in the top 10.</Text>}
      </Screen>
    );
  }

  const live = chart.price ?? coin.price;
  const total = balances?.reduce((sum, b) => sum + b.amount, 0) ?? 0;
  const up = (chart.change ?? coin.change24h ?? 0) >= 0;

  const swap = () => {
    const cur = getChain(chainId);
    // The coin itself if it's a chain's own coin (BTC, SOL, ETH…); otherwise the token on this network.
    const native = cur.coingeckoId === id ? cur : CHAINS.find((c) => !c.testnet && c.coingeckoId === id);
    const target = !cur.testnet && native ? { toChain: native.id, to: native.symbol } : { toChain: cur.id, to: coin.symbol };
    router.push({ pathname: '/swap', params: target });
  };

  return (
    <Screen>
      <Header title={coin.name} />

      <View style={s.head}>
        <Image source={{ uri: coin.image }} style={s.logo} />
        <View style={{ flex: 1 }}>
          <Text style={s.big}>{price(live)}</Text>
          <Text style={[s.chg, { color: tone(chart.change ?? coin.change24h) }]}>{`${pct(chart.change ?? coin.change24h)} ${range}`}</Text>
        </View>
      </View>

      <View style={s.card}>
        <MiniSpark points={chart.points.length ? chart.points : coin.spark24h} up={up} width={Dimensions.get('window').width - 68} height={150} />
        <View style={s.ranges}>
          {RANGES.map((r) => (
            <Pressable key={r} style={[s.rangeBtn, r === range && s.rangeOn]} onPress={() => setRange(r)}>
              <Text style={[s.rangeText, r === range && { color: colors.primary }]}>{r}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={s.stats}>
        <Stat label="1H" value={pct(coin.change1h)} color={tone(coin.change1h)} />
        <Stat label="1D" value={pct(coin.change24h)} color={tone(coin.change24h)} />
        <Stat label="VOLUME 24H" value={compact(coin.volume24h)} />
        <Stat label="MARKET CAP" value={compact(coin.marketCap)} />
      </View>

      <View style={s.card}>
        <Text style={s.label}>YOUR BALANCE</Text>
        {balances === null ? <ActivityIndicator color={colors.primary} />
          : !balances.length ? <Text style={s.small}>{`You don't hold ${coin.symbol} on this network yet.`}</Text>
          : (
            <>
              <Text style={s.balance}>{hideBalance ? '••••' : `${total.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${coin.symbol}`}</Text>
              {!hideBalance ? <Text style={s.small}>{`≈ ${money(total * live)}`}</Text> : null}
              {balances.length > 1 || balances[0].chain.id !== chainId ? balances.map((b) => (
                <View key={b.chain.id} style={s.balRow}>
                  <Text style={s.small}>{b.chain.name}</Text>
                  <Text style={s.balAmt}>{hideBalance ? '••••' : `${b.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}`}</Text>
                </View>
              )) : null}
            </>
          )}
      </View>

      <Pressable style={s.cta} onPress={swap}>
        <Text style={s.ctaText}>{`Swap ${coin.symbol}`}</Text>
      </Pressable>
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.label}>{label}</Text>
      <Text style={[s.statVal, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface },
  big: { color: colors.text, fontSize: 28, fontWeight: '800' },
  chg: { fontSize: 13, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 8 },
  ranges: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  rangeBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  rangeOn: { backgroundColor: colors.tint },
  rangeText: { color: colors.muted, fontWeight: '700', fontSize: 12 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexBasis: '47%', flexGrow: 1, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 },
  statVal: { color: colors.text, fontSize: 15, fontWeight: '800' },
  label: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  balance: { color: colors.text, fontSize: 22, fontWeight: '800' },
  balRow: { flexDirection: 'row', justifyContent: 'space-between' },
  balAmt: { color: colors.text, fontSize: 12, fontWeight: '700' },
  small: { color: colors.muted, fontSize: 12 },
  cta: { backgroundColor: colors.primary, borderRadius: 16, paddingVertical: 16, alignItems: 'center' },
  ctaText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
});
