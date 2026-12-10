import { Feather } from '@expo/vector-icons';
import { router, usePathname, useSegments } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Dimensions, KeyboardAvoidingView, PanResponder, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { CHAINS, getChain } from '../constants/chains';
import { useLiveTokens } from '../hooks/useLiveTokens';
import { colors } from '../constants/theme';
import { useBalance } from '../hooks/useBalance';
import { useHistory } from '../hooks/useHistory';
import { usePrice } from '../hooks/usePrice';
import { api } from '../services/api';
import { useAppStore, useChainAddress } from '../store';

/** A button the assistant adds: opens a screen prefilled; the user still reviews and confirms. */
type AiAction =
  | { type: 'swap'; label: string; params: { fromChain: string; fromToken: string; toChain: string; toToken: string; amount?: string } }
  | { type: 'send'; label: string; params: { chain: string; to: string; amount?: string } }
  | { type: 'token'; label: string; params: { id: string } };

/** Live swap quote the assistant fetched. */
type QuoteCard = {
  type: 'quote'; fromChain: string; toChain: string; fromToken: string; toToken: string;
  amount: string; toAmount: string; toAmountMin: string; route: string; durationSec?: number; gasUsd?: number;
};

type Msg = { role: 'user' | 'assistant'; content: string; actions?: AiAction[]; cards?: QuoteCard[] };

const SUGGESTIONS = [
  "What's my portfolio worth?",
  'How much USDT for 0.1 ETH?',
  "What's trending in the market?",
  'Swap SOL to BTC',
  'Summarise my recent transactions',
];

const chainName = (id: string) => CHAINS.find((c) => c.id === id)?.name ?? id;
const num = (v: string) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 6 });

/** Looks like a 12/24-word recovery phrase or a 64-hex private key: never sent anywhere. */
const looksSecret = (t: string) =>
  /\b(0x)?[0-9a-fA-F]{64}\b/.test(t) || /^\s*([a-z]{3,8}\s+){11,23}[a-z]{3,8}\s*$/.test(t.trim().toLowerCase());

/** Floating AI button shown on every signed-in page; opens the chat as a bottom sheet. */
export function AiFab() {
  const { token } = useAppStore();
  const segments = useSegments();
  const path = usePathname();
  const [open, setOpen] = useState(false);

  const hidden = !token || segments[0] === '(auth)' || path === '/scan' || path === '/assistant';

  // Draggable: drag to move anywhere, tap to open. Position is kept while the app runs.
  const { width, height } = Dimensions.get('window');
  const pos = useRef(new Animated.ValueXY({ x: width - 76, y: height - 190 })).current;
  const start = useRef({ x: 0, y: 0 });
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start.current = { x: (pos.x as any).__getValue(), y: (pos.y as any).__getValue() };
      },
      onPanResponderMove: (_, g) => {
        pos.setValue({
          x: Math.min(Math.max(start.current.x + g.dx, 8), width - 64),
          y: Math.min(Math.max(start.current.y + g.dy, 40), height - 80),
        });
      },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) setOpen(true);
      },
    }),
  ).current;

  return (
    <>
      {!hidden && (
        <Animated.View style={[s.fab, { transform: pos.getTranslateTransform() }]} {...pan.panHandlers}>
          <Feather name="message-circle" size={24} color={colors.onPrimary} />
        </Animated.View>
      )}
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)} />
          <View style={s.sheet}>
            <AiChat onClose={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

export function AiChat({ onClose }: { onClose: () => void }) {
  const { chainId, token, addresses, setChain } = useAppStore();
  const chain = getChain(chainId);
  const address = useChainAddress();
  const { balance } = useBalance();
  const { price } = usePrice(chain.coingeckoId);
  const txs = useHistory();
  const live = useLiveTokens(chain, address);

  /** Runs an assistant button: switch to the right network, then open the screen prefilled. */
  const runAction = (a: AiAction) => {
    onClose();
    if (a.type === 'token') return router.push({ pathname: '/token/[id]', params: { id: a.params.id } });
    if (a.type === 'send') {
      if (a.params.chain !== chainId) setChain(a.params.chain);
      return router.push({ pathname: '/send', params: { to: a.params.to, ...(a.params.amount ? { amount: a.params.amount } : {}) } });
    }
    if (a.params.fromChain !== chainId) setChain(a.params.fromChain);
    router.push({
      pathname: '/swap',
      params: { toChain: a.params.toChain, to: a.params.toToken, fromToken: a.params.fromToken, ...(a.params.amount ? { amount: a.params.amount } : {}) },
    });
  };
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<any>(null);

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setError(null);
    if (looksSecret(q)) {
      setInput('');
      setError('That looks like a recovery phrase or private key, so it was not sent. Never share it with anyone, including AI.');
      return;
    }
    const next: Msg[] = [...messages, { role: 'user', content: q }];
    setMessages(next);
    setInput('');
    setBusy(true);
    try {
      const tokens = live.held.map((h) => ({ symbol: h.token.symbol, balance: h.balance, usd: h.usd ?? null }));
      const coinUsd = balance != null && price != null ? Number(balance) * price : null;
      const wallet = {
        network: chain.name,
        chainId: chain.id,
        symbol: chain.symbol,
        testnet: !!chain.testnet,
        address,
        // Public addresses on every chain, so the assistant can quote cross-chain swaps into this wallet.
        addresses,
        balance,
        usdPrice: price,
        tokens,
        portfolioUsd: coinUsd != null ? coinUsd + tokens.reduce((s, t) => s + (t.usd ?? 0), 0) : null,
        recent: txs.items.slice(0, 10).map((t) => ({ direction: t.direction, amount: t.amount, counterparty: t.counterparty, status: t.status, timestamp: t.timestamp })),
      };
      // Only text goes back as history; buttons and cards stay on this device.
      const history = next.map((m) => ({ role: m.role, content: m.content }));
      const res = await api<{ reply: string; actions?: AiAction[]; cards?: QuoteCard[] }>('/ai/chat', { body: { messages: history, wallet } });
      setMessages([...next, { role: 'assistant', content: res.reply || '(no answer)', actions: res.actions, cards: res.cards }]);
    } catch (e: any) {
      setError(e?.status === 401 ? 'Sign-in to the backend expired. Lock and unlock the wallet, then try again.' : e?.message ?? 'AI request failed');
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  };

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.top}>
        <View style={s.handle} />
        <View style={s.titleRow}>
          <View style={s.avatar}><Feather name="cpu" size={16} color={colors.primary} /></View>
          <Text style={s.title}>AI assistant</Text>
          <Pressable onPress={onClose} hitSlop={12}><Feather name="x" size={22} color={colors.muted} /></Pressable>
        </View>
      </View>

      <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.muted}>{`Sees your public addresses, ${chain.name} balance, tokens and recent transactions, never your recovery phrase or keys. It can fetch live prices and swap quotes and prepare a swap or send, but you always review and confirm it yourself.`}</Text>
        {!token && <Text style={s.err}>Backend offline or not signed in: the assistant needs the backend.</Text>}

        {messages.length === 0 && (
          <View style={s.suggestions}>
            {SUGGESTIONS.map((q) => (
              <Pressable key={q} style={s.chip} onPress={() => ask(q)}>
                <Text style={s.chipText}>{q}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {messages.map((m, i) => (
          <View key={i} style={{ gap: 8 }}>
            <View style={[s.bubble, m.role === 'user' ? s.mine : s.theirs]}>
              <Text style={[s.msg, m.role === 'user' && { color: colors.onPrimary }]} selectable>{m.content}</Text>
            </View>
            {m.cards?.map((c, j) => (
              <View key={`c${j}`} style={s.quote}>
                <Text style={s.quoteLabel}>LIVE QUOTE</Text>
                <Text style={s.quoteMain}>{`${num(c.amount)} ${c.fromToken} → ${num(c.toAmount)} ${c.toToken}`}</Text>
                <Text style={s.quoteSub}>
                  {`${chainName(c.fromChain)}${c.fromChain !== c.toChain ? ` → ${chainName(c.toChain)}` : ''} · via ${c.route}`}
                </Text>
                <Text style={s.quoteSub}>
                  {`Min ${num(c.toAmountMin)} ${c.toToken}${c.gasUsd ? ` · fee ≈ $${c.gasUsd.toFixed(2)}` : ''}${c.fromChain !== c.toChain && c.durationSec ? ` · ~${Math.max(1, Math.round(c.durationSec / 60))} min` : ''}`}
                </Text>
              </View>
            ))}
            {m.actions?.map((a, j) => (
              <Pressable key={`a${j}`} style={s.action} onPress={() => runAction(a)}>
                <Feather name={a.type === 'swap' ? 'repeat' : a.type === 'send' ? 'arrow-up-right' : 'trending-up'} size={15} color={colors.primary} />
                <Text style={s.actionText} numberOfLines={1}>{a.label}</Text>
                <Feather name="chevron-right" size={15} color={colors.primary} />
              </Pressable>
            ))}
          </View>
        ))}
        {busy && <View style={[s.bubble, s.theirs]}><ActivityIndicator color={colors.primary} /></View>}
        {error && <Text style={s.err}>{error}</Text>}
      </ScrollView>

      <View style={s.bar}>
        <TextInput
          style={s.input}
          placeholder="Ask about your wallet..."
          placeholderTextColor={colors.muted}
          value={input}
          onChangeText={setInput}
          multiline
          maxLength={1000}
        />
        <Pressable style={[s.send, (!input.trim() || busy) && { opacity: 0.4 }]} disabled={!input.trim() || busy} onPress={() => ask(input)}>
          <Feather name="arrow-up" size={20} color={colors.onPrimary} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fab: {
    position: 'absolute', left: 0, top: 0, width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { height: '80%', backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  root: { flex: 1, backgroundColor: colors.background },
  top: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '700' },
  content: { padding: 20, gap: 12 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  err: { color: colors.danger, fontSize: 13 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  chip: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.tint, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: colors.primary, fontWeight: '600', fontSize: 13 },
  bubble: { maxWidth: '85%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary, borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 6 },
  msg: { color: colors.text, fontSize: 15, lineHeight: 21 },
  quote: { alignSelf: 'flex-start', maxWidth: '85%', backgroundColor: colors.tint, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 3 },
  quoteLabel: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  quoteMain: { color: colors.text, fontSize: 16, fontWeight: '800' },
  quoteSub: { color: colors.muted, fontSize: 12 },
  action: { alignSelf: 'flex-start', maxWidth: '85%', flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  actionText: { color: colors.primary, fontWeight: '700', fontSize: 14, flexShrink: 1 },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, paddingBottom: 24, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
  input: { flex: 1, maxHeight: 120, backgroundColor: colors.surface, color: colors.text, borderRadius: 18, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
