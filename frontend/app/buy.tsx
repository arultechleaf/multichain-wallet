import { Feather } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Body, Button, Card, Header, Input, Screen, SectionLabel } from '../src/components';
import { CHAINS, getChain } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { api } from '../src/services/api';
import { useAppStore, useChainAddress } from '../src/store';

/** Mainnets Transak can deliver to (same list as the backend's buy module). */
const BUYABLE = ['ethereum', 'bitcoin', 'solana', 'tron', 'polygon', 'bnb', 'avalanche', 'arbitrum', 'optimism', 'base'];
const TOKENS = BUYABLE.filter((id) => id !== 'bitcoin');
const FIATS = ['INR', 'USD', 'AED', 'EUR', 'GBP'] as const;
const QUICK: Record<(typeof FIATS)[number], number[]> = { INR: [1000, 5000, 10000], USD: [50, 100, 250], AED: [200, 500, 1000], EUR: [50, 100, 250], GBP: [50, 100, 250] };

/** Buy crypto with card / bank through Transak; the backend creates a one-time checkout link. */
export default function BuyScreen() {
  const { chainId, setChain, token } = useAppStore();
  const chain = getChain(chainId);
  const address = useChainAddress();
  const [asset, setAsset] = useState<string>(chain.symbol);
  const [fiat, setFiat] = useState<(typeof FIATS)[number]>('INR');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!BUYABLE.includes(chainId)) {
    return (
      <Screen>
        <Header title="Buy crypto" />
        <Body color={colors.muted}>
          {chain.testnet ? `${chain.name} coins are free test coins: get them from a faucet, not with money.` : `Buying is not available on ${chain.name}.`} Pick a network to buy on:
        </Body>
        <Chips value="" options={BUYABLE} label={(id) => CHAINS.find((c) => c.id === id)?.name ?? id} onChange={setChain} />
      </Screen>
    );
  }

  const assets = TOKENS.includes(chainId) ? [chain.symbol, 'USDT', 'USDC'] : [chain.symbol];
  const picked = assets.includes(asset) ? asset : chain.symbol;

  const start = async () => {
    setError(null);
    if (!address) return setError('Wallet locked');
    if (!token) return setError('Not signed in to the backend. Check Settings → Help and support.');
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>('/buy/session', {
        body: { chainId, address, asset: picked === chain.symbol ? 'native' : picked, fiatCurrency: fiat, ...(Number(amount) > 0 ? { fiatAmount: Number(amount) } : {}) },
      });
      if (!/^https:\/\/global(-stg)?\.transak\.com\//.test(url)) throw new Error('Unexpected checkout link');
      await Linking.openURL(url);
    } catch (e: any) {
      setError(e?.message ?? 'Could not start the purchase');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Buy crypto" />
      <SectionLabel>{`Coin · ${chain.name}`}</SectionLabel>
      <Chips value={picked} options={assets} onChange={setAsset} />
      <SectionLabel>Pay with</SectionLabel>
      <Chips value={fiat} options={[...FIATS]} onChange={(f) => { setFiat(f as (typeof FIATS)[number]); setAmount(''); }} />
      <SectionLabel>{`Amount (${fiat}, optional)`}</SectionLabel>
      <Input value={amount} onChangeText={(t) => setAmount(t.replace(/[^0-9.]/g, ''))} placeholder="Enter on the next page if empty" keyboardType="decimal-pad" />
      <Chips value={amount} options={QUICK[fiat].map(String)} label={(q) => Number(q).toLocaleString()} onChange={setAmount} />
      <Card>
        <Text style={s.small}>Delivered to your wallet</Text>
        <Text style={s.addr} selectable>{address}</Text>
      </Card>
      {error && <Body color={colors.danger}>{error}</Body>}
      <Button label={busy ? 'Opening checkout...' : 'Continue to payment'} disabled={busy} onPress={start} />
      <View style={s.note}>
        <Feather name="shield" size={14} color={colors.success} />
        <Text style={s.noteText}>Payment, identity check (KYC) and fees are handled by Transak, a licensed provider. The coins are sent straight to the address above; this app never holds your money.</Text>
      </View>
    </Screen>
  );
}

function Chips({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label?: (v: string) => string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((o) => (
        <Pressable key={o} onPress={() => onChange(o)} style={[s.chip, o === value && s.on]}>
          <Text style={[s.chipText, o === value && { color: colors.onPrimary }]}>{label ? label(o) : o}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  small: { color: colors.text, fontWeight: '700', fontSize: 13 },
  addr: { color: colors.muted, fontSize: 12, fontFamily: 'monospace', marginTop: 4 },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  noteText: { flex: 1, color: colors.muted, fontSize: 12 },
});
