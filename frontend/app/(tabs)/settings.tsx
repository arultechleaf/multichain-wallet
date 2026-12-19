import { router } from 'expo-router';
import { useEffect } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { webVault } from '../../src/services/web-vault';
import { Button, Group, Header, Row, Screen, SectionLabel } from '../../src/components';
import { API_URL } from '../../src/constants/config';
import { getChain } from '../../src/constants/chains';
import { colors } from '../../src/constants/theme';
import { authenticate } from '../../src/services/biometric';
import { walletService } from '../../src/services/wallet.service';
import { useAppStore } from '../../src/store';
import { initials, usePrefs } from '../../src/store/prefs';
import { useActiveWalletName } from '../../src/store/wallets';
import { ActiveWalletLogo } from '../../src/components/WalletLogo';
import { useSession } from '../../src/hooks/useSession';
import { CURRENCIES } from '../../src/hooks/useFx';
import { enableReceiveAlerts, notificationsSupported } from '../../src/hooks/useReceiveAlerts';
import { shortAddress } from '../../src/utils/format';

export default function SettingsScreen() {
  const { address, token, chainId, reset } = useAppStore();
  const { biometricUnlock, currency, allowScreenshots, receiveAlerts, set, load } = usePrefs();
  const walletName = useActiveWalletName();
  const { start } = useSession();
  useEffect(() => { load(); }, [load]);

  const toggleBiometric = async (on: boolean) => {
    // Turning it off needs the fingerprint once, so someone else can't just switch it off.
    if (!on && !(await authenticate('Turn off fingerprint unlock'))) return;
    set({ biometricUnlock: on });
  };

  const remove = () =>
    Alert.alert(`Remove "${walletName}"?`, 'Only this wallet is removed from the device. Without its recovery phrase its funds are lost forever.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (!(await authenticate('Remove wallet'))) return;
          const others = await walletService.wipe();
          reset();
          if (others) await start(); // open the next wallet
          else router.replace('/(auth)/welcome');
        },
      },
    ]);

  return (
    <Screen>
      <Header title="Settings" />

      <Pressable style={s.walletCard} onPress={() => router.push('/wallet')}>
        <ActiveWalletLogo size={44} radius={12} />
        <View style={{ flex: 1 }}>
          <Text style={s.name}>{walletName}</Text>
          <Text style={s.addr}>{shortAddress(address)}</Text>
        </View>
      </Pressable>

      <SectionLabel>Security</SectionLabel>
      <Group>
        <Row label="Fingerprint unlock" toggle={biometricUnlock} onToggle={toggleBiometric} />
        <Row
          label="Payment received alerts"
          toggle={receiveAlerts}
          onToggle={async (on) => {
            if (on && !notificationsSupported()) {
              Alert.alert('Update needed', 'Payment alerts need the latest app build. Please install the new version.');
              return;
            }
            if (on && !(await enableReceiveAlerts())) {
              Alert.alert('Notifications are off', 'Allow notifications for ProofChain Wallet in your phone settings to get payment alerts.');
              return;
            }
            set({ receiveAlerts: on });
          }}
        />
        <Row label="Allow screenshots" toggle={allowScreenshots} onToggle={(on) => set({ allowScreenshots: on })} />
        <Row label="Recovery phrase" onPress={() => router.push({ pathname: '/wallet', params: { show: 'phrase' } })} />
        <Row label="Lock wallet" onPress={() => {
          reset();
          // Web: drop the vault key too, so the browser password is needed again.
          if (Platform.OS === 'web') { webVault.lock(); window.location.reload(); return; }
          router.replace('/(auth)/unlock');
        }} last />
      </Group>

      <SectionLabel>Preferences</SectionLabel>
      <Group>
        <Row label="Network" value={getChain(chainId).name} onPress={() => router.push('/(tabs)')} />
        <Row
          label="Currency"
          value={currency}
          onPress={() => Alert.alert('Currency', 'Show balances and prices in', [
            ...CURRENCIES.map((c) => ({ text: c === currency ? `${c} ✓` : c, onPress: () => set({ currency: c }) })),
          ])}
        />
        <Row label="Network nodes" onPress={() => router.push('/nodes')} />
        <Row label="Address book" onPress={() => router.push('/contacts')} />
        <Row label="Multisig wallets" onPress={() => router.push('/multisig')} />
        <Row label="Token Market" value="Top 10 tokens" onPress={() => router.push('/market')} />
        <Row
          label="Help and support"
          onPress={() => Alert.alert('Help', `Backend: ${API_URL}\nStatus: ${token ? 'signed in' : 'offline'}\n\nNever share your recovery phrase or private key with anyone, including support.`)}
          last
        />
      </Group>

      <View style={{ height: 24 }} />
      <Button label="Remove wallet" variant="danger" onPress={remove} />
    </Screen>
  );
}

const s = StyleSheet.create({
  walletCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 14 },
  avatar: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.onPrimary, fontWeight: '800' },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  addr: { color: colors.muted, fontSize: 12 },
});
