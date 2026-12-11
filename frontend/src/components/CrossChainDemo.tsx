import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CHAINS, type Chain } from '../constants/chains';
import { colors } from '../constants/theme';
import { usePrice } from '../hooks/usePrice';
import { formatAmount } from '../utils/format';
import { isValidAmount } from '../utils/validation';
import { Button, Card } from './index';

const STEP_MS = 1500;

/**
 * Shows how a cross-chain swap would look between test networks. Nothing is signed or sent: no bridge
 * supports these testnets. Every state says so, so it can't be mistaken for a real transfer.
 */
export function CrossChainDemo({ chain }: { chain: Chain }) {
  const targets = CHAINS.filter((c) => c.testnet && c.family === 'evm' && c.id !== chain.id);
  const [to, setTo] = useState(targets[0]);
  const [amount, setAmount] = useState('1');
  /** null = not playing; 0-2 = current step; 3 = finished. */
  const [step, setStep] = useState<number | null>(null);
  const { price: fromPrice } = usePrice(chain.coingeckoId);
  const { price: toPrice } = usePrice(to.coingeckoId);

  useEffect(() => {
    if (step === null || step > 2) return;
    const t = setTimeout(() => setStep(step + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [step]);

  const valid = isValidAmount(amount);
  const out = valid && fromPrice && toPrice ? formatAmount(String((Number(amount) * fromPrice) / toPrice), 6) : null;
  const steps = [`Send ${chain.symbol} on ${chain.name}`, 'Bridge moves the value across', `Receive ${to.symbol} on ${to.name}`];
  const playing = step !== null && step < 3;

  return (
    <Card>
      <Text style={s.title}>Cross-chain preview</Text>
      <Text style={s.badge}>DEMO · NO REAL TRANSFER</Text>
      <Text style={s.note}>No bridge supports these test networks, so your coins do not move. On mainnet this works for real through LI.FI.</Text>
      <View style={s.chips}>
        {targets.map((c) => (
          <Pressable key={c.id} disabled={playing} style={[s.chip, c.id === to.id && s.chipOn]} onPress={() => { setTo(c); setStep(null); }}>
            <Text style={[s.chipText, c.id === to.id && { color: colors.primary }]}>{c.name}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.row}>
        <TextInput style={s.amount} keyboardType="decimal-pad" accessibilityLabel={`Demo amount in ${chain.symbol}`} editable={!playing} value={amount}
          onChangeText={(v) => { setAmount(v.replace(',', '.').replace(/[^0-9.]/g, '')); setStep(null); }} />
        <Text style={s.strong}>{chain.symbol}</Text>
        <Feather name="arrow-right" size={16} color={colors.muted} />
        <Text style={[s.strong, { flex: 1, textAlign: 'right' }]} numberOfLines={1}>{`${out ? `≈ ${out}` : '--'} ${to.symbol}`}</Text>
      </View>
      <Text style={s.note}>Estimate from mainnet prices, before fees.</Text>
      {step !== null && steps.map((text, i) => (
        <View key={text} style={s.step}>
          <Feather name={step > i ? 'check-circle' : step === i ? 'loader' : 'circle'} size={15} color={step >= i ? colors.primary : colors.muted} />
          <Text style={{ color: step >= i ? colors.text : colors.muted, fontSize: 13 }}>{text}</Text>
        </View>
      ))}
      {step === 3 ? <Text style={s.finished}>Demo finished. Nothing was sent and your balances are unchanged.</Text> : null}
      <Button variant="ghost" disabled={!out || playing} onPress={() => setStep(0)} label={playing ? 'Playing demo…' : 'Play demo'} />
    </Card>
  );
}

const s = StyleSheet.create({
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  badge: { color: colors.warning, fontSize: 11, fontWeight: '800' },
  note: { color: colors.muted, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 4 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.tint },
  chipText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  amount: { minWidth: 48, color: colors.text, fontSize: 18, fontWeight: '800', padding: 0 },
  strong: { color: colors.text, fontSize: 14, fontWeight: '700' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  finished: { color: colors.warning, fontSize: 13, fontWeight: '700' },
});
