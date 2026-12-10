import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '../constants/theme';
import { useSession } from '../hooks/useSession';
import { walletService } from '../services/wallet.service';
import { initials } from '../store/prefs';
import { useWallets } from '../store/wallets';
import { WalletLogo } from './WalletLogo';
import { shortAddress } from '../utils/format';

/** Bottom sheet: switch wallet, add a new one, or import one. */
export function WalletSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { wallets, activeId, refresh } = useWallets();
  const { start, busy, error } = useSession();
  const [switching, setSwitching] = useState<string | null>(null);

  useEffect(() => { if (visible) refresh(); }, [visible, refresh]);

  const pick = async (id: string) => {
    if (id === activeId) return onClose();
    setSwitching(id);
    try {
      await walletService.setActive(id);
      await start(); // reloads addresses + backend sign-in for this wallet
      onClose();
    } finally {
      setSwitching(null);
    }
  };

  const go = (path: '/(auth)/create' | '/(auth)/import') => { onClose(); router.push(path); };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <View style={s.head}>
            <Text style={s.title}>Your wallets</Text>
            <Pressable style={s.close} onPress={onClose} hitSlop={8}>
              <Feather name="x" size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 10 }}>
            {wallets.map((w) => {
              const on = w.id === activeId;
              return (
                <Pressable key={w.id} style={[s.item, on && s.itemOn]} disabled={busy} onPress={() => pick(w.id)}>
                  <WalletLogo seed={w.id} size={40} radius={20} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{w.name}</Text>
                    <Text style={s.addr}>{shortAddress(w.address)}</Text>
                  </View>
                  {switching === w.id ? <ActivityIndicator color={colors.primary} /> : on ? <Feather name="check" size={18} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          {error ? <Text style={s.err}>{error}</Text> : null}

          <Pressable style={s.add} onPress={() => go('/(auth)/create')}>
            <Text style={s.addText}>+ Add new wallet</Text>
          </Pressable>
          <Pressable style={s.import} onPress={() => go('/(auth)/import')}>
            <Text style={s.importText}>Import wallet</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 36, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  close: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  itemOn: { borderColor: colors.primary },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.text, fontWeight: '800', fontSize: 13 },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  addr: { color: colors.muted, fontSize: 12 },
  err: { color: colors.danger, fontSize: 13 },
  add: { backgroundColor: colors.primary, borderRadius: 16, paddingVertical: 16, alignItems: 'center' },
  addText: { color: colors.onPrimary, fontWeight: '700', fontSize: 15 },
  import: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingVertical: 16, alignItems: 'center' },
  importText: { color: colors.text, fontWeight: '700', fontSize: 15 },
});
