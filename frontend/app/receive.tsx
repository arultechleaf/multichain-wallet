import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Header } from '../src/components';
import { CoinIcon } from '../src/components/CoinIcon';
import { getChain } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { useAppStore, useChainAddress } from '../src/store';
import { useActiveWalletName } from '../src/store/wallets';

const NOTE = {
  evm: 'Same address on every EVM network. Check the sender uses the right network.',
  bitcoin: 'Native SegWit address. Send only Bitcoin to it.',
  solana: 'Send only SOL on the Solana network to this address.',
  tron: 'Send only TRX on the Tron network to this address.',
} as const;

export default function ReceiveScreen() {
  const chain = getChain(useAppStore((s) => s.chainId));
  const address = useChainAddress();
  const walletName = useActiveWalletName();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!address) return;
    await Clipboard.setStringAsync(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const share = () => {
    if (address) Share.share({ message: `My ${chain.name}${chain.testnet ? ' (testnet)' : ''} address:\n${address}` });
  };

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={s.content}>
        <Header title={`Receive ${chain.symbol}`} />

        <View style={s.qrCard}>
          <View style={s.walletRow}>
            <CoinIcon chain={chain} size={30} />
            <View>
              <Text style={s.walletName}>{walletName}</Text>
              <Text style={s.network}>{`${chain.name}${chain.testnet ? ' · Testnet' : ''}`}</Text>
            </View>
          </View>
          {address && (
            <View style={s.qrBox}>
              <QRCode value={address} size={200} backgroundColor="#fff" color="#000" ecl="M" />
            </View>
          )}
          <Text style={s.caption}>Scan to send to this wallet</Text>
        </View>

        <Pressable style={s.addrCard} onPress={copy}>
          <Text style={s.addrLabel}>Your address</Text>
          <Text style={s.addr} selectable>{address}</Text>
        </Pressable>

        <Text style={s.note}>{NOTE[chain.family]}</Text>
      </ScrollView>

      <View style={s.footer}>
        <Pressable style={[s.btn, s.copyBtn]} onPress={copy}>
          <Feather name={copied ? 'check' : 'copy'} size={18} color={colors.onPrimary} />
          <Text style={[s.btnText, { color: colors.onPrimary }]}>{copied ? 'Copied' : 'Copy'}</Text>
        </Pressable>
        <Pressable style={[s.btn, s.shareBtn]} onPress={share}>
          <Feather name="share" size={18} color={colors.text} />
          <Text style={s.btnText}>Share</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 56, gap: 14, paddingBottom: 24 },
  qrCard: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 22, padding: 18, alignItems: 'center', gap: 14 },
  walletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  walletName: { color: colors.text, fontWeight: '700', fontSize: 15 },
  network: { color: colors.muted, fontSize: 12 },
  qrBox: { backgroundColor: '#fff', padding: 14, borderRadius: 18 },
  caption: { color: colors.muted, fontSize: 12 },
  addrCard: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 14, gap: 4 },
  addrLabel: { color: colors.muted, fontSize: 12 },
  addr: { color: colors.primary, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  note: { color: colors.muted, fontSize: 12 },
  footer: { flexDirection: 'row', gap: 12, padding: 20, paddingBottom: 32 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16, borderRadius: 16 },
  copyBtn: { backgroundColor: colors.primary },
  shareBtn: { borderWidth: 1, borderColor: colors.border },
  btnText: { color: colors.text, fontWeight: '700', fontSize: 15 },
});
