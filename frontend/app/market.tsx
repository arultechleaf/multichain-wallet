import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Header } from '../src/components';
import { MarketList } from '../src/components/MarketList';
import { getChain } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { CURRENCIES } from '../src/hooks/useFx';
import { useMarkets } from '../src/hooks/useMarkets';
import { useAppStore } from '../src/store';
import { usePrefs } from '../src/store/prefs';

/** Live market (opened from Settings): top 10 coins by 24 h volume. Tap a coin for balance, chart and swap. */
export default function MarketScreen() {
  const chainId = useAppStore((s) => s.chainId);
  const chain = getChain(chainId);
  const markets = useMarkets();
  const { currency, set } = usePrefs();
  const offline = markets.error && !markets.coins.length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={markets.reload} tintColor={colors.primary} />}
    >
      <Header
        title="Token Market"
        right={
          <View style={s.headerMeta}>
            <Text style={s.networkText}>{chain.testnet ? 'Testnet' : 'Mainnet'}</Text>
            <View style={s.live}>
              <View style={[s.dot, { backgroundColor: offline ? colors.warning : colors.success }]} />
              <Text style={[s.liveText, { color: offline ? colors.warning : colors.success }]}>{offline ? 'Offline' : 'Live'}</Text>
            </View>
          </View>
        }
      />

      <View style={s.segment}>
        {CURRENCIES.map((c) => (
          <Pressable key={c} style={[s.segBtn, c === currency && s.segOn]} onPress={() => set({ currency: c })}>
            <Text style={[s.segText, c === currency && { color: colors.onPrimary }]}>{c}</Text>
          </Pressable>
        ))}
      </View>

      <MarketList />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { padding: 18, paddingTop: 52, gap: 14, paddingBottom: 60 },
  headerMeta: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  networkText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { fontSize: 13, fontWeight: '700' },
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 4 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10 },
  segOn: { backgroundColor: colors.primary },
  segText: { color: colors.text, fontWeight: '700', fontSize: 13 },
});
