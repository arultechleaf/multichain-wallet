import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Dimensions, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isNative } from '../chains/swap';
import type { Holding, LiveToken } from '../chains/tokenData';
import type { Token } from '../chains/tokens';
import type { Chain } from '../constants/chains';
import { colors } from '../constants/theme';
import { formatAmount } from '../utils/format';
import { CoinIcon } from './CoinIcon';

const TOKEN_COLOR: Record<string, string> = { USDT: '#26A17B', USDC: '#2775CA' };
const usd = (v?: number) => (v == null ? '' : v >= 1 ? `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `$${v.toPrecision(2)}`);

/** Token logo: the chain's coin badge, the token's live logo, or a coloured letter. */
export function TokenIcon({ chain, token, size = 26 }: { chain: Chain; token?: Token & { logoURI?: string }; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (!token || isNative(token)) return <CoinIcon chain={chain} size={size} />;
  if (token.logoURI && !broken) {
    return <Image source={{ uri: token.logoURI }} style={{ width: size, height: size, borderRadius: size / 2 }} onError={() => setBroken(true)} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: TOKEN_COLOR[token.symbol] ?? colors.muted, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.42 }}>{token.symbol === 'USDT' ? '₮' : token.symbol === 'USDC' ? '$' : token.symbol.slice(0, 1)}</Text>
    </View>
  );
}

interface Row { token: LiveToken; balance?: string; usd?: number }

/**
 * Bottom sheet to pick a token: pinned tokens (coin + known stablecoins), then what the wallet holds,
 * then the live list. Searches symbol, name or contract address.
 */
export function TokenPicker({ visible, onClose, chain, pinned, held, list, loading, error, onRetry, exclude, onPick }: {
  visible: boolean;
  /** Live list failed to load (pinned and held tokens still show). */
  error?: boolean;
  onRetry?: () => void;
  onClose: () => void;
  chain: Chain;
  pinned: Token[];
  held: Holding[];
  list: LiveToken[];
  loading: boolean;
  /** Contract to hide (the other side of a same-chain swap). */
  exclude?: string;
  onPick: (t: LiveToken) => void;
}) {
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const key = (c: string) => (chain.family === 'evm' ? c.toLowerCase() : c);
    const live = new Map(list.map((t) => [key(t.contract), t]));
    const seen = new Set<string>();
    const out: Row[] = [];
    const add = (r: Row) => {
      const k = key(r.token.contract);
      if (seen.has(k) || (exclude && k === key(exclude))) return;
      seen.add(k);
      out.push(r);
    };
    const s = q.trim().toLowerCase();
    const match = (t: Token) => !s || t.symbol.toLowerCase().includes(s) || t.name.toLowerCase().includes(s) || t.contract.toLowerCase() === s;
    // Pinned and held first, enriched with live logo / price.
    for (const t of pinned) if (match(t)) add({ token: { verified: true, ...t, ...live.get(key(t.contract)), symbol: t.symbol } });
    for (const h of held) if (match(h.token)) add(h);
    // Then the live list: exact symbol matches first when searching.
    const rest = list.filter(match);
    if (s) rest.sort((a, b) => Number(b.symbol.toLowerCase() === s) - Number(a.symbol.toLowerCase() === s) || Number(b.verified) - Number(a.verified));
    for (const t of rest) {
      if (out.length >= 150) break;
      add({ token: t });
    }
    return out;
  }, [q, pinned, held, list, exclude, chain.family]);

  const heldMap = useMemo(() => new Map(held.map((h) => [h.token.contract, h])), [held]);

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <View style={s.root}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[s.sheet, { height: Math.round(Dimensions.get('window').height * 0.8) }]}>
        <View style={s.head}>
          <Text style={s.title}>{`Select token · ${chain.name}`}</Text>
          <Pressable onPress={onClose} hitSlop={10}><Feather name="x" size={20} color={colors.text} /></Pressable>
        </View>
        <View style={s.search}>
          <Feather name="search" size={16} color={colors.muted} />
          <TextInput style={s.input} placeholder="Search name, symbol or address" placeholderTextColor={colors.muted} value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} />
        </View>
        {error ? (
          <Pressable style={s.errBox} onPress={onRetry}>
            <Feather name="wifi-off" size={14} color={colors.warning} />
            <Text style={s.errText}>{`Couldn't load the full token list. Tap to retry.`}</Text>
          </Pressable>
        ) : null}
        <FlatList
          style={{ flex: 1 }}
          data={rows}
          keyExtractor={(r: Row) => r.token.contract}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          ListEmptyComponent={loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} /> : <Text style={s.empty}>No tokens found</Text>}
          renderItem={({ item }: { item: Row }) => {
            const h = item.balance ? item : heldMap.get(item.token.contract);
            return (
              <Pressable style={s.row} onPress={() => { onPick(item.token); setQ(''); onClose(); }}>
                <TokenIcon chain={chain} token={item.token} size={36} />
                <View style={{ flex: 1 }}>
                  <View style={s.symRow}>
                    <Text style={s.sym}>{item.token.symbol}</Text>
                    {!item.token.verified ? <Text style={s.warn}>UNVERIFIED</Text> : null}
                  </View>
                  <Text style={s.name} numberOfLines={1}>{item.token.name}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {h?.balance ? <Text style={s.bal}>{formatAmount(h.balance, 6)}</Text> : null}
                  <Text style={s.price}>{h?.usd != null ? usd(h.usd) : usd(item.token.priceUSD)}</Text>
                </View>
              </Pressable>
            );
          }}
        />
      </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17,17,17,0.35)' },
  errBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF7E6', borderRadius: 12, padding: 10 },
  errText: { color: colors.warning, fontSize: 12, flex: 1 },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  input: { flex: 1, color: colors.text, paddingVertical: 10, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  symRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sym: { color: colors.text, fontSize: 15, fontWeight: '800' },
  warn: { color: colors.warning, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  name: { color: colors.muted, fontSize: 12 },
  bal: { color: colors.text, fontSize: 14, fontWeight: '700' },
  price: { color: colors.muted, fontSize: 12 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 24 },
});
