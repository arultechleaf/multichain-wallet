import { Feather } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { getSwapStatus } from '../chains/swap';
import type { Token } from '../chains/tokens';
import { SwapRecord, loadSwapHistory } from '../chains/swapHistory';
import { getChain, txLink } from '../constants/chains';
import { colors } from '../constants/theme';
import { useAppStore } from '../store';
import { formatAmount } from '../utils/format';
import { TokenIcon } from './TokenPicker';

/** Swaps made in this app session (shown at once, before LI.FI / the explorer index them). */
const session: SwapRecord[] = [];
export const rememberSwap = (r: Omit<SwapRecord, 'state' | 'createdAt'>) => {
  session.unshift({ ...r, state: 'pending', createdAt: Date.now() });
};

const STATE = {
  pending: { label: 'Pending', color: colors.warning, bg: '#FEF3C7', icon: 'clock' },
  done: { label: 'Completed', color: colors.success, bg: '#DCFCE7', icon: 'check-circle' },
  failed: { label: 'Failed', color: colors.danger, bg: '#FEE2E2', icon: 'x-circle' },
  refunded: { label: 'Refunded', color: colors.muted, bg: colors.surface, icon: 'rotate-ccw' },
} as const;

/** Chain coin -> undefined (CoinIcon); tokens -> logo or letter. */
const icon = (c: ReturnType<typeof getChain>, symbol: string, logoURI?: string) =>
  symbol === c.symbol ? undefined : ({ symbol, name: symbol, contract: symbol, decimals: 0, logoURI } as Token & { logoURI?: string });

/** Filter tabs; "Failed" also holds refunded swaps. */
const FILTERS = {
  all: { label: 'All', empty: 'No swaps yet.', match: () => true },
  pending: { label: 'Pending', empty: 'No pending swaps.', match: (x: SwapRecord) => x.state === 'pending' },
  done: { label: 'Completed', empty: 'No completed swaps yet.', match: (x: SwapRecord) => x.state === 'done' },
  failed: { label: 'Failed', empty: 'No failed swaps.', match: (x: SwapRecord) => x.state === 'failed' || x.state === 'refunded' },
};
type Filter = keyof typeof FILTERS;
const FILTER_IDS = Object.keys(FILTERS) as Filter[];

const ago = (ms: number) => {
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
};

/** This wallet's swaps (LI.FI + Sepolia + this session). Refreshes every 30 s, or every 10 s while one is pending. */
export function useSwapHistory() {
  const addresses = useAppStore((s) => s.addresses);
  const [items, setItems] = useState<SwapRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await loadSwapHistory(addresses, session);
      // Session swaps still pending: ask LI.FI for their status directly.
      await Promise.all(list.filter((x) => x.state === 'pending').map(async (x) => {
        const from = getChain(x.fromChain);
        try {
          const st = await getSwapStatus({ fromChain: from, toChain: getChain(x.toChain), tool: x.tool } as any, x.hash);
          Object.assign(x, { state: st.state, receivingHash: st.receivingHash ?? x.receivingHash });
        } catch { /* next time */ }
      }));
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, [addresses]);

  useEffect(() => { reload(); }, [reload]);
  const waiting = items.some((x) => x.state === 'pending');
  useEffect(() => {
    const t = setInterval(reload, waiting ? 10_000 : 30_000);
    return () => clearInterval(t);
  }, [reload, waiting]);

  return { items, loading, reload };
}

export function SwapHistoryList() {
  const { items, loading, reload } = useSwapHistory();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const shown = items.filter(FILTERS[filter].match);

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title}>Swap history</Text>
        <Pressable onPress={reload} hitSlop={8} style={{ padding: 4 }}>
          {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <Feather name="refresh-cw" size={15} color={colors.muted} />}
        </Pressable>
      </View>
      <View style={s.filters}>
        {FILTER_IDS.map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)} style={[s.filter, filter === f && s.filterOn]}>
            <Text style={[s.filterText, filter === f && { color: colors.primary }]}>{`${FILTERS[f].label} ${items.filter(FILTERS[f].match).length}`}</Text>
          </Pressable>
        ))}
      </View>

      {!shown.length ? (
        <Text style={s.empty}>{loading ? 'Loading your swaps…' : items.length ? FILTERS[filter].empty : 'No swaps yet for this wallet.'}</Text>
      ) : shown.map((x) => {
        const from = getChain(x.fromChain);
        const to = getChain(x.toChain);
        const st = STATE[x.state];
        const isOpen = open === x.hash;
        return (
          <View key={x.hash} style={s.rowWrap}>
            <Pressable style={s.row} onPress={() => setOpen(isOpen ? null : x.hash)}>
              <View>
                <TokenIcon chain={from} token={icon(from, x.fromSymbol, x.fromLogo)} size={32} />
                <View style={s.badge}><TokenIcon chain={to} token={icon(to, x.toSymbol, x.toLogo)} size={18} /></View>
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={s.pair}>{`${x.fromSymbol} → ${x.toSymbol}`}</Text>
                <Text style={s.sub} numberOfLines={1}>{`${from.id !== to.id ? `${from.name} → ${to.name}` : from.name} · ${ago(x.createdAt)}`}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.amt}>{`-${formatAmount(x.amount)} ${x.fromSymbol}`}</Text>
                <Text style={[s.amt, { color: x.state === 'done' ? colors.success : colors.muted }]}>{`${x.state === 'done' ? '+' : '~'}${formatAmount(x.toAmount)} ${x.toSymbol}`}</Text>
                <View style={[s.pill, { backgroundColor: st.bg }]}>
                  <Feather name={st.icon} size={10} color={st.color} />
                  <Text style={[s.pillText, { color: st.color }]}>{st.label}</Text>
                </View>
              </View>
            </Pressable>
            {isOpen ? (
              <View style={s.details}>
                <Detail k="Route" v={x.tool} />
                <Detail k="Date" v={new Date(x.createdAt).toLocaleString()} />
                {x.message ? <Detail k="Note" v={x.message} /> : null}
                {from.txUrl ? <Link label="Source transaction" url={txLink(from, x.hash)} /> : null}
                {x.receivingHash && to.txUrl ? <Link label="Destination transaction" url={txLink(to, x.receivingHash)} /> : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const Detail = ({ k, v }: { k: string; v: string }) => (
  <View style={s.detail}><Text style={s.sub}>{k}</Text><Text style={s.detailV}>{v}</Text></View>
);
const Link = ({ label, url }: { label: string; url: string }) => (
  <Pressable onPress={() => Linking.openURL(url)} style={s.detail}>
    <Text style={[s.detailV, { color: colors.primary }]}>{label}</Text>
    <Feather name="external-link" size={13} color={colors.primary} />
  </Pressable>
);

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 8, marginTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '800', color: colors.text },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  filterOn: { backgroundColor: colors.tint },
  filterText: { fontSize: 12, fontWeight: '700', color: colors.muted },
  empty: { color: colors.muted, fontSize: 13, paddingVertical: 8 },
  rowWrap: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  badge: { position: 'absolute', right: -6, bottom: -4, borderRadius: 10, borderWidth: 2, borderColor: colors.card },
  pair: { fontSize: 14, fontWeight: '700', color: colors.text },
  sub: { fontSize: 12, color: colors.muted },
  amt: { fontSize: 12, fontWeight: '600', color: colors.text },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, marginTop: 3 },
  pillText: { fontSize: 10, fontWeight: '700' },
  details: { backgroundColor: colors.surface, borderRadius: 12, padding: 10, gap: 6, marginBottom: 8 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  detailV: { fontSize: 12, fontWeight: '600', color: colors.text, flexShrink: 1, textAlign: 'right' },
});
