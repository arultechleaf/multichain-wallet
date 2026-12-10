import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { Body, Button, Group, Header, Input, Row, Screen } from '../src/components';
import { getChain } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { useBalance } from '../src/hooks/useBalance';
import { useHistory } from '../src/hooks/useHistory';
import { usePrice } from '../src/hooks/usePrice';
import { authenticate } from '../src/services/biometric';
import { chainService } from '../src/services/chain.service';
import { walletService } from '../src/services/wallet.service';
import { useAppStore, useChainAddress } from '../src/store';
import { initials } from '../src/store/prefs';
import { useActiveWalletName, useWallets } from '../src/store/wallets';
import { ActiveWalletLogo } from '../src/components/WalletLogo';
import { formatAmount, shortAddress } from '../src/utils/format';
import { useFiat } from '../src/hooks/useFx';

type Secret = { kind: 'phrase' | 'key'; value: string } | null;

export default function WalletDetailsScreen() {
  const { show } = useLocalSearchParams<{ show?: string }>();
  const chain = getChain(useAppStore((s) => s.chainId));
  const address = useChainAddress();
  const walletName = useActiveWalletName();
  const { activeId, rename, refresh } = useWallets();
  const { balance } = useBalance();
  const { price } = usePrice(chain.coingeckoId);
  const { value: fiat, money } = useFiat();
  const txs = useHistory();
  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(walletName);
  const [secret, setSecret] = useState<Secret>(null);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { setName(walletName); }, [walletName]);

  // Block screenshots / screen recording while a secret is visible.
  useEffect(() => {
    if (!secret) return;
    preventScreenCaptureAsync('secret');
    return () => { allowScreenCaptureAsync('secret'); };
  }, [secret]);

  const reveal = async (kind: 'phrase' | 'key') => {
    if (secret?.kind === kind) return setSecret(null);
    if (!(await authenticate(kind === 'phrase' ? 'Show recovery phrase' : 'Export private key'))) return;
    const value = kind === 'phrase' ? await walletService.getPhrase() : await chainService.exportEvmPrivateKey();
    if (value) setSecret({ kind, value });
  };

  // Opened from Settings > Recovery phrase.
  useEffect(() => { if (show === 'phrase') reveal('phrase'); }, [show]);

  const saveName = () => {
    const n = name.trim().slice(0, 24);
    if (n && activeId) rename(activeId, n);
    setRenaming(false);
  };

  const usd = balance !== null ? fiat(balance, price) || money(0) : '--';
  const txCount = txs.loading ? '...' : txs.items.length ? `${txs.items.length}${txs.items.length >= 25 ? '+' : ''}` : 'None yet';

  return (
    <Screen>
      <Header title="Wallet details" />

      <View style={s.hero}>
        <View style={{ marginBottom: 6 }}><ActiveWalletLogo size={72} radius={20} /></View>
        <Text style={s.name}>{walletName}</Text>
        <Text style={s.addr}>{shortAddress(address)}</Text>
        <Pressable style={s.copy} onPress={async () => { if (address) { await Clipboard.setStringAsync(address); setCopied(true); } }}>
          <Text style={s.copyText}>{copied ? 'Copied' : 'Copy address'}</Text>
        </Pressable>
      </View>

      <Group>
        <Row label="Network" value={chain.name} />
        <Row label="Balance" value={balance !== null ? `${formatAmount(balance, 6)} ${chain.symbol}` : '--'} />
        <Row label="Value" value={usd} />
        <Row label="Transactions" value={txCount} last />
      </Group>

      {renaming && (
        <View style={{ gap: 10 }}>
          <Input value={name} onChangeText={setName} placeholder="Wallet name" maxLength={24} autoFocus onSubmitEditing={saveName} />
          <Button label="Save name" onPress={saveName} />
        </View>
      )}

      <Group>
        <Row label="Rename wallet" onPress={() => setRenaming((v) => !v)} />
        <Row label={secret?.kind === 'phrase' ? 'Hide recovery phrase' : 'Show recovery phrase'} onPress={() => reveal('phrase')} />
        {chain.family === 'evm' ? (
          <Row label={secret?.kind === 'key' ? 'Hide private key' : 'Export private key'} onPress={() => reveal('key')} last />
        ) : (
          <Row label="Export private key" value="EVM networks only" last />
        )}
      </Group>

      {secret && (
        <View style={s.secret}>
          <Text style={s.secretTitle}>{secret.kind === 'phrase' ? 'Recovery phrase' : 'EVM private key'}</Text>
          {secret.kind === 'phrase' ? (
            <View style={s.words}>
              {secret.value.split(' ').map((w, i) => (
                <Text key={i} style={s.word}>{`${i + 1}. ${w}`}</Text>
              ))}
            </View>
          ) : (
            <Text style={s.key} selectable>{secret.value}</Text>
          )}
          <Body color={colors.danger}>Anyone with this can take all your funds. Write it down offline; never paste it into a website or chat.</Body>
        </View>
      )}

      <Text style={s.note}>Never share your recovery phrase or private key with anyone.</Text>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, marginBottom: 6 },
  avatar: { width: 72, height: 72, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  avatarText: { color: colors.onPrimary, fontWeight: '800', fontSize: 22 },
  name: { color: colors.text, fontSize: 18, fontWeight: '700' },
  addr: { color: colors.muted, fontSize: 13 },
  copy: { marginTop: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 9 },
  copyText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  secret: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.dangerBorder, borderRadius: 18, padding: 16, gap: 10 },
  secretTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  word: { color: colors.text, backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, fontSize: 14, minWidth: '30%' },
  key: { color: colors.text, fontFamily: 'monospace', fontSize: 13 },
  note: { color: colors.muted, fontSize: 12, textAlign: 'center' },
});
