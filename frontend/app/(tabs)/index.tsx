import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { liquiditySupported } from '../../src/chains/liquidity';
import type { Token } from '../../src/chains/tokens';
import { TokenIcon } from '../../src/components/TokenPicker';
import { useLivePrices, useLiveTokens } from '../../src/hooks/useLiveTokens';
import { Animated, Dimensions, Easing, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { CoinIcon } from '../../src/components/CoinIcon';
import { CHAINS, addressLink, getChain } from '../../src/constants/chains';
import { colors } from '../../src/constants/theme';
import { useBalance } from '../../src/hooks/useBalance';
import { useHistory } from '../../src/hooks/useHistory';
import { useTokens } from '../../src/hooks/useTokens';
import { RANGES, Range, usePrice } from '../../src/hooks/usePrice';
import { useAppStore, useChainAddress } from '../../src/store';
import { usePrefs } from '../../src/store/prefs';
import { useActiveWalletName } from '../../src/store/wallets';
import { ActiveWalletLogo } from '../../src/components/WalletLogo';
import { WalletSheet } from '../../src/components/WalletSheet';
import { AddressTypeSheet, hasAddressTypes, useAddressTypeLabel } from '../../src/components/AddressTypeSheet';
import { CURRENCIES, useFx } from '../../src/hooks/useFx';
import { formatAmount, shortAddress } from '../../src/utils/format';

const relDay = (ms: number) => {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** "0xbcfb • • • • c441" for the wallet card. */
const cardAddress = (a?: string | null) => (a ? `${a.slice(0, 6)}  •  •  •  •  ${a.slice(-4)}` : '—');

export default function HomeScreen() {
  const { chainId, setChain } = useAppStore();
  const address = useChainAddress();
  const chain = getChain(chainId);
  const { hideBalance, currency, set: setPref, load } = usePrefs();
  const { money, value: fiatValue } = useFx(currency);
  const walletName = useActiveWalletName();
  const [walletsOpen, setWalletsOpen] = useState(false);
  const { balance, error, loading, refresh } = useBalance();
  const [range, setRange] = useState<Range>('1D');
  const price = usePrice(chain.coingeckoId, range);
  const spot = usePrice(chain.coingeckoId, '1D'); // balance value always at the current price
  const txs = useHistory();
  const tokens = useTokens();
  const live = useLiveTokens(chain, address);
  // Known tokens (USDT / USDC) always, plus everything else the wallet holds, biggest first.
  const tokenRows = useMemo(() => {
    const k = (c: string) => (chain.family === 'evm' ? c.toLowerCase() : c);
    const rows: { token: Token & { logoURI?: string }; balance: string }[] = [];
    const seen = new Set<string>();
    for (const h of live.held) { seen.add(k(h.token.contract)); rows.push(h); }
    for (const t of tokens.items) if (!seen.has(k(t.token.contract))) rows.push(t);
    return rows;
  }, [live.held, tokens.items, chain.family]);
  const tokenPrices = useLivePrices(chain, useMemo(() => tokenRows.map((r) => r.token.contract), [tokenRows]));
  const tokenUsd = (r: { token: Token; balance: string }) => {
    const p = tokenPrices[r.token.contract] ?? r.token.usd;
    return p != null ? Number(r.balance) * p : null;
  };
  const tokensTotal = tokenRows.reduce((sum, r) => sum + (tokenUsd(r) ?? 0), 0);
  const [picker, setPicker] = useState(false);
  const pillRef = useRef<ComponentRef<typeof Pressable>>(null);
  const [anchor, setAnchor] = useState({ top: 100, right: 18 });

  /** Measure the network pill so the dropdown opens right under it. */
  const openPicker = () => {
    pillRef.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ top: y + h + 6, right: Math.max(8, Dimensions.get('window').width - (x + w)) });
      setPicker(true);
    });
    if (!pillRef.current) setPicker(true);
  };

  const [copied, setCopied] = useState(false);
  const [btcSheet, setBtcSheet] = useState(false);
  const addrTypeLabel = useAddressTypeLabel(chain);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copyAddress = async () => {
    if (!address) return;
    await Clipboard.setStringAsync(address);
    setCopied(true);
  };

  const onRefresh = () => { refresh(); price.reload(); spot.reload(); txs.reload(); tokens.reload(); live.retry(); };
  const recent = txs.items.slice(0, 5);
  // Total = coin + every token with a known price.
  const usd = balance !== null && spot.price != null ? Number(balance) * spot.price + tokensTotal : null;
  const up = (price.change ?? 0) >= 0;
  const hidden = (v: string) => (hideBalance ? '••••' : v);
  const offline = price.error && price.price == null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        {/* Header */}
        <View style={s.header}>
          <Pressable style={s.walletBtn} onPress={() => setWalletsOpen(true)} onLongPress={() => router.push('/wallet')}>
            <ActiveWalletLogo size={36} radius={10} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                <Text style={s.walletName} numberOfLines={1}>{walletName}</Text>
                <Feather name="chevron-down" size={13} color={colors.text} />
              </View>
              <Text style={s.address} numberOfLines={1}>{shortAddress(address)}</Text>
            </View>
          </Pressable>
          <Pressable ref={pillRef} style={s.netPill} onPress={openPicker}>
            <View style={[s.dot, chain.testnet && { backgroundColor: colors.warning }]} />
            <Text style={s.netText} numberOfLines={1}>{chain.name}</Text>
            <Feather name="chevron-down" size={13} color={colors.text} />
          </Pressable>
          <Pressable style={s.iconBtn} onPress={() => router.push('/(tabs)/settings')}>
            <Feather name="settings" size={16} color={colors.text} />
          </Pressable>
        </View>

        {/* Wallet card */}
        <View style={s.walletCard}>
          <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs>
              <LinearGradient id="wc" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#6D4AFF" />
                <Stop offset="0.55" stopColor="#3B2496" />
                <Stop offset="1" stopColor="#1A1340" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#wc)" />
            <Circle cx="92" cy="8" r="30" fill="#ffffff" fillOpacity={0.06} />
            <Circle cx="100" cy="100" r="22" fill="#ffffff" fillOpacity={0.04} />
          </Svg>

          <View style={{ gap: 2 }}>
            <View style={s.rowBetween}>
              <Text style={s.wcLabel}>TOTAL BALANCE</Text>
              <Pressable hitSlop={12} onPress={() => setPref({ hideBalance: !hideBalance })}>
                <Feather name={hideBalance ? 'eye-off' : 'eye'} size={16} color="rgba(255,255,255,0.85)" />
              </Pressable>
            </View>
            <Text style={s.wcBalance} numberOfLines={1} adjustsFontSizeToFit>
              {hidden(loading && balance === null ? '...' : usd != null ? money(usd) : '--')}
            </Text>
            {chain.testnet && <Text style={s.wcNote}>{`Testnet · ${currency} uses mainnet price`}</Text>}
          </View>

          {hasAddressTypes(chain) && (
            <Pressable style={s.btcType} onPress={() => setBtcSheet(true)} hitSlop={6}>
              <Text style={s.btcTypeText}>{addrTypeLabel}</Text>
              <Feather name="chevron-down" size={12} color="#fff" />
            </Pressable>
          )}

          <View style={s.rowBetween}>
            <Pressable style={s.wcAddrBtn} onPress={copyAddress} hitSlop={8}>
              <Text style={s.wcAddress} numberOfLines={1}>{cardAddress(address)}</Text>
              <View style={s.wcCopy}>
                <Feather name={copied ? 'check' : 'copy'} size={12} color="#fff" />
                {copied && <Text style={s.wcCopied}>Copied</Text>}
              </View>
            </Pressable>
            {address && addressLink(chain, address) ? (
              <Pressable style={[s.wcCopy, { marginRight: 'auto', marginLeft: -4 }]} hitSlop={8} onPress={() => Linking.openURL(addressLink(chain, address))}>
                <Feather name="external-link" size={12} color="#fff" />
              </Pressable>
            ) : null}
            <View style={s.wcCoin}>
              <Feather name="layers" size={12} color="#fff" />
              <Text style={s.wcCoinText}>{hidden(`${balance !== null ? formatAmount(balance, 6) : '--'} ${chain.symbol}`)}</Text>
            </View>
          </View>
        </View>
        {error && <Text style={s.error} numberOfLines={3}>{error}</Text>}

        {/* Send / Receive */}
        <View style={s.actions}>
          <Pressable style={[s.action, s.sendBtn]} onPress={() => router.push('/send')}>
            <Feather name="arrow-up-right" size={16} color={colors.onPrimary} />
            <Text style={[s.actionText, { color: colors.onPrimary }]}>Send</Text>
          </Pressable>
          <Pressable style={[s.action, s.receiveBtn]} onPress={() => router.push('/receive')}>
            <Feather name="arrow-down-left" size={16} color={colors.text} />
            <Text style={s.actionText}>Receive</Text>
          </Pressable>
          <Pressable style={[s.action, s.receiveBtn]} onPress={() => router.push('/swap')}>
            <Feather name="repeat" size={16} color={colors.text} />
            <Text style={s.actionText}>Swap</Text>
          </Pressable>
          <Pressable style={[s.action, s.receiveBtn]} onPress={() => router.push('/buy')}>
            <Feather name="credit-card" size={16} color={colors.text} />
            <Text style={s.actionText}>Buy</Text>
          </Pressable>
        </View>
        {liquiditySupported(chain) && (
          <View style={s.actions}>
            <Pressable style={[s.action, s.receiveBtn]} onPress={() => router.push('/liquidity')}>
              <Feather name="droplet" size={16} color={colors.primary} />
              <Text style={s.actionText}>Liquidity</Text>
            </Pressable>
          </View>
        )}

        {/* Tokens: known stablecoins + everything this wallet holds, live prices */}
        {(tokens.supported || tokenRows.length > 0) && (
          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.emptyTitle}>Your tokens</Text>
              {tokens.loading || live.loading ? <Text style={s.small}>Updating…</Text>
                : tokens.error ? <Text style={[s.small, { color: colors.warning }]}>Couldn't load</Text>
                : Object.keys(tokenPrices).length ? <LiveDot offline={false} /> : null}
            </View>
            {tokenRows.map((t, i) => {
              const v = tokenUsd(t);
              const p = tokenPrices[t.token.contract] ?? t.token.usd;
              return (
                <View key={t.token.contract} style={[s.tokenRow, i > 0 && s.txDivider]}>
                  <TokenIcon chain={chain} token={t.token} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.txTitle}>{t.token.symbol}</Text>
                    <Text style={s.small} numberOfLines={1}>{p != null ? `${money(p)} · ${t.token.name}` : t.token.name}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.txTitle}>{hidden(formatAmount(t.balance, 4))}</Text>
                    {!hideBalance && v != null && <Text style={s.small}>{`≈ ${money(v)}`}</Text>}
                  </View>
                </View>
              );
            })}
            {!tokenRows.length && !tokens.loading && !tokens.error && <Text style={s.small}>Loading tokens…</Text>}
          </View>
        )}

        {/* Market */}
        <View style={s.rowBetween}>
          <Text style={s.section}>Token Market</Text>
          <LiveDot offline={offline} />
        </View>

        <View style={s.segment}>
          {CURRENCIES.map((c) => (
            <Pressable key={c} style={[s.segBtn, c === currency && s.segOn]} onPress={() => setPref({ currency: c })}>
              <Text style={[s.segText, c === currency && { color: colors.onPrimary }]}>{c}</Text>
            </Pressable>
          ))}
        </View>

        <View style={s.card}>
          <View style={s.rowBetween}>
            <View style={s.coinRow}>
              <CoinIcon chain={chain} size={32} />
              <View style={{ flexShrink: 1 }}>
                <Text style={s.coinName} numberOfLines={1}>{chain.name}</Text>
                <Text style={s.small}>{`${chain.symbol} / ${currency}`}</Text>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <FlashPrice key={`${chain.id}:${range}`} value={price.price} text={money(price.price)} />
              {price.change != null && (
                <Text style={[s.change, { color: up ? colors.success : colors.danger }]}>
                  {`${up ? '▲' : '▼'} ${Math.abs(price.change).toFixed(2)}%`}
                </Text>
              )}
            </View>
          </View>

          <Sparkline points={price.points} />

          <View style={s.ranges}>
            {RANGES.map((r) => (
              <Pressable key={r} style={[s.rangeBtn, r === range && s.rangeOn]} onPress={() => setRange(r)}>
                <Text style={[s.rangeText, r === range && { color: colors.primary }]}>{r}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Activity */}
        <View style={s.card}>
          {txs.loading && recent.length === 0 && <Text style={s.small}>Loading...</Text>}
          {!txs.loading && recent.length === 0 && (
            <View style={s.emptyRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.emptyTitle}>{`No ${chain.symbol} yet`}</Text>
                <Text style={s.small}>{`Receive ${chain.symbol} to get started`}</Text>
              </View>
              <Pressable style={s.emptyBtn} onPress={() => router.push('/receive')}>
                <Feather name="message-circle" size={16} color={colors.primary} />
              </Pressable>
            </View>
          )}
          {recent.length > 0 && (
            <>
              <View style={s.rowBetween}>
                <Text style={s.emptyTitle}>Recent activity</Text>
                <Pressable hitSlop={8} onPress={() => router.push('/(tabs)/activity')}>
                  <Text style={s.seeAll}>See all</Text>
                </Pressable>
              </View>
              <View>
                {recent.map((t, i) => {
                  const incoming = t.direction === 'in';
                  return (
                    <Pressable key={t.hash} style={[s.txRow, i > 0 && s.txDivider]} onPress={() => router.push('/(tabs)/activity')}>
                      <View style={s.txIcon}>
                        <Feather name={incoming ? 'arrow-down-left' : 'arrow-up-right'} size={15} color={incoming ? colors.success : colors.text} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.txTitle}>{incoming ? 'Received' : 'Sent'}</Text>
                        <Text style={s.small}>{t.status === 'confirmed' && t.timestamp ? relDay(t.timestamp) : t.status}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[s.txTitle, incoming && { color: colors.success }]}>
                          {hidden(`${incoming ? '+' : '-'}${formatAmount(t.amount, 6)} ${chain.symbol}`)}
                        </Text>
                        {!hideBalance && fiatValue(t.amount, spot.price) ? <Text style={s.small}>{`≈ ${fiatValue(t.amount, spot.price)}`}</Text> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </View>
      </ScrollView>

      <WalletSheet visible={walletsOpen} onClose={() => setWalletsOpen(false)} />
      {hasAddressTypes(chain) && <AddressTypeSheet chain={chain} visible={btcSheet} onClose={() => setBtcSheet(false)} />}

      {/* Network picker */}
      {/* Network dropdown: opens right under the network pill */}
      <Modal visible={picker} transparent animationType="fade" onRequestClose={() => setPicker(false)}>
        <Pressable style={s.backdrop} onPress={() => setPicker(false)}>
          <View style={[s.dropdown, { top: anchor.top, right: anchor.right }]}>
            <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
              {([['Mainnet', false], ['Testnet', true]] as const).map(([title, test]) => {
                const list = CHAINS.filter((c) => !!c.testnet === test);
                if (!list.length) return null;
                return (
                  <View key={title}>
                    <Text style={[s.groupTitle, test && { color: colors.warning }]}>{title}</Text>
                    {list.map((c) => {
                      const on = c.id === chainId;
                      return (
                        <Pressable key={c.id} style={[s.dropRow, on && s.dropRowOn]} onPress={() => { setChain(c.id); setPicker(false); }}>
                          <CoinIcon chain={c} size={20} />
                          <Text style={[s.dropText, on && { color: colors.primary, fontWeight: '700' }]} numberOfLines={1}>{c.name}</Text>
                          {on && <Feather name="check" size={14} color={colors.primary} />}
                        </Pressable>
                      );
                    })}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Price text that flashes green (up) or red (down) for a moment when a live update changes it. */
function FlashPrice({ value, text }: { value: number | null; text: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before == null || value == null || before === value) return;
    setFlash(value > before ? 'up' : 'down');
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [value]);

  const color = flash === 'up' ? colors.success : flash === 'down' ? colors.danger : colors.text;
  return <Text style={[s.price, { color }]} numberOfLines={1}>{text}</Text>;
}

/** Small pulsing dot + "Live" (amber "Offline" when no price could be fetched). */
function LiveDot({ offline }: { offline: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const c = offline ? colors.warning : colors.success;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={s.liveDotWrap}>
        {!offline && (
          <Animated.View
            style={[s.liveDot, { position: 'absolute', backgroundColor: c, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }]}
          />
        )}
        <View style={[s.liveDot, { backgroundColor: c }]} />
      </View>
      <Text style={[s.liveText, { color: c }]}>{offline ? 'Offline' : 'Live'}</Text>
    </View>
  );
}

function Sparkline({ points }: { points: number[] }) {
  const W = 300, H = 90;
  if (points.length < 2) return <View style={{ height: H }} />;
  const min = Math.min(...points), max = Math.max(...points);
  const range = max - min || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * (W - 4) + 2, 8 + (1 - (p - min) / range) * (H - 16)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lx] = xy[xy.length - 1];
  const c = colors.primary;
  return (
    <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c} stopOpacity={0.12} />
          <Stop offset="1" stopColor={c} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {[0.5].map((f) => <Line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke={colors.border} strokeWidth={1} strokeDasharray="3 5" />)}
      <Path d={`${line} L${lx},${H} L2,${H} Z`} fill="url(#fill)" />
      <Path d={line} stroke={c} strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

const s = StyleSheet.create({
  content: { padding: 18, paddingTop: 52, gap: 14, paddingBottom: 120 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },

  // Header
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  walletBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  iconBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  walletName: { color: colors.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  address: { color: colors.muted, fontSize: 11, marginTop: 1 },
  netPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, height: 34, borderRadius: 17, maxWidth: 140 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  netText: { color: colors.text, fontSize: 12, fontWeight: '600', flexShrink: 1 },

  // Wallet card
  walletCard: { borderRadius: 20, padding: 18, gap: 16, overflow: 'hidden', minHeight: 170, justifyContent: 'space-between' },
  btcType: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 10, height: 24, borderRadius: 12, marginBottom: -6 },
  btcTypeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  wcAddrBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, marginRight: 10 },
  wcCopy: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 7, height: 22, borderRadius: 11 },
  wcCopied: { color: '#fff', fontSize: 10, fontWeight: '700' },
  wcLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  wcBalance: { color: '#fff', fontSize: 30, fontWeight: '800' },
  wcNote: { color: 'rgba(255,255,255,0.6)', fontSize: 10 },
  wcAddress: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600', letterSpacing: 1, flexShrink: 1 },
  wcCoin: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  wcCoinText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 11 },

  // Actions
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 12 },
  sendBtn: { backgroundColor: colors.primary },
  receiveBtn: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  actionText: { color: colors.text, fontSize: 13, fontWeight: '700' },

  // Market
  section: { color: colors.text, fontSize: 15, fontWeight: '800' },
  liveDotWrap: { width: 6, height: 6, alignItems: 'center', justifyContent: 'center' },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { fontSize: 11, fontWeight: '700' },
  segment: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 3 },
  segBtn: { flex: 1, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.primary },
  segText: { color: colors.text, fontSize: 12, fontWeight: '700' },

  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 14, gap: 12 },
  coinRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, marginRight: 8 },
  coinName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  price: { color: colors.text, fontSize: 14, fontWeight: '800' },
  change: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  small: { color: colors.muted, fontSize: 10 },
  ranges: { flexDirection: 'row', justifyContent: 'space-between' },
  rangeBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  rangeOn: { backgroundColor: colors.tint },
  rangeText: { color: colors.muted, fontWeight: '600', fontSize: 11 },

  // Activity
  emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emptyTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  emptyBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  seeAll: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  txDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  tokenRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  tokenIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tokenIconText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  txIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  txTitle: { color: colors.text, fontSize: 12, fontWeight: '600' },

  // Network picker
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.08)' },
  dropdown: {
    position: 'absolute', width: 220, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border,
    paddingVertical: 6, paddingHorizontal: 6,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10,
  },
  groupTitle: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', paddingHorizontal: 8, marginTop: 6, marginBottom: 2 },
  dropRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 9 },
  dropRowOn: { backgroundColor: colors.tint },
  dropText: { flex: 1, color: colors.text, fontSize: 13 },
});
