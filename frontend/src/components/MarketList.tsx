import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../constants/theme';
import { useFiat } from '../hooks/useFx';
import { MarketCoin, useMarkets } from '../hooks/useMarkets';

const pct = (v: number | null) => (v == null ? '--' : `${v >= 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(2)}%`);
const tone = (v: number | null) => (v == null ? colors.muted : v >= 0 ? colors.success : colors.danger);

/** Small 1D price line, green when the day is up and red when it's down. */
export function MiniSpark({ points, up, width = 64, height = 28 }: { points: number[]; up: boolean; width?: number; height?: number }) {
  if (points.length < 2) return <View style={{ width, height }} />;
  const min = Math.min(...points), max = Math.max(...points);
  const r = max - min || 1;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * width).toFixed(1)},${(2 + (1 - (p - min) / r) * (height - 4)).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={up ? colors.success : colors.danger} strokeWidth={1.6} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

function Row({ coin, rank, last }: { coin: MarketCoin; rank: number; last: boolean }) {
  const { price, compact } = useFiat();
  return (
    <Pressable style={[s.row, !last && s.divider]} onPress={() => router.push({ pathname: '/token/[id]', params: { id: coin.id } })}>
      <Text style={s.rank}>{rank}</Text>
      <Image source={{ uri: coin.image }} style={s.logo} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.name} numberOfLines={1}>{coin.name}</Text>
        <Text style={s.small} numberOfLines={1}>
          {`${coin.symbol} · Vol ${compact(coin.volume24h)}`}
        </Text>
      </View>
      <MiniSpark points={coin.spark24h} up={(coin.change24h ?? 0) >= 0} />
      <View style={s.right}>
        <Text style={s.price} numberOfLines={1}>{price(coin.price)}</Text>
        <Text style={[s.chg, { color: tone(coin.change24h) }]}>{`${pct(coin.change24h)} 1D`}</Text>
        <Text style={[s.chg1h, { color: tone(coin.change1h) }]}>{`${pct(coin.change1h)} 1H`}</Text>
      </View>
    </Pressable>
  );
}

/** Dashboard card: top 10 coins by 24 h trading volume, live. Tap a coin for its detail screen. */
export function MarketList({ title }: { title?: React.ReactNode }) {
  const { coins, error, loading } = useMarkets();
  return (
    <View style={s.card}>
      {title}
      <Text style={s.sub}>Top 10 by 24h trading volume. Tap a token for your balance, live chart and swap.</Text>
      {loading && !coins.length ? <Text style={s.small}>Loading market…</Text> : null}
      {error && !coins.length ? <Text style={[s.small, { color: colors.warning }]}>Couldn't load the market. Pull down to retry.</Text> : null}
      {coins.map((c, i) => <Row key={c.id} coin={c} rank={i + 1} last={i === coins.length - 1} />)}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 4 },
  sub: { color: colors.muted, fontSize: 12, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rank: { color: colors.muted, fontSize: 12, width: 16, textAlign: 'center' },
  logo: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface },
  name: { color: colors.text, fontSize: 14, fontWeight: '700' },
  small: { color: colors.muted, fontSize: 11 },
  right: { alignItems: 'flex-end', minWidth: 92 },
  price: { color: colors.text, fontSize: 14, fontWeight: '800' },
  chg: { fontSize: 11, fontWeight: '700' },
  chg1h: { fontSize: 10, fontWeight: '600', opacity: 0.85 },
});
