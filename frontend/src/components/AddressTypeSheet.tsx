import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { btcAddressFor } from '../chains/bitcoin';
import { BTC_TYPES } from '../chains/btcType';
import { solAddressFor } from '../chains/solana';
import { SOL_TYPES } from '../chains/solType';
import type { Chain } from '../constants/chains';
import { colors } from '../constants/theme';
import { walletService } from '../services/wallet.service';
import { useAppStore } from '../store';
import { usePrefs } from '../store/prefs';

const mask = (a: string) => `${a.slice(0, 6)}******${a.slice(-6)}`;

/** Chains that offer more than one address style from the same phrase. */
export const hasAddressTypes = (chain: Chain) => chain.family === 'bitcoin' || chain.family === 'solana';

/** Current style label for the chip on the wallet card. */
export function useAddressTypeLabel(chain: Chain) {
  const { btcAddressType, solAddressType } = usePrefs();
  if (chain.family === 'bitcoin') return BTC_TYPES.find((t) => t.id === btcAddressType)?.label ?? '';
  if (chain.family === 'solana') return SOL_TYPES.find((t) => t.id === solAddressType)?.label ?? '';
  return '';
}

/**
 * Bottom sheet listing the address styles for this chain (Bitcoin: Legacy…Taproot, Solana: Phantom / Trust Wallet).
 * Picking one switches the wallet's address on that chain family.
 */
export function AddressTypeSheet({ chain, visible, onClose }: { chain: Chain; visible: boolean; onClose: () => void }) {
  const prefs = usePrefs();
  const isBtc = chain.family === 'bitcoin';
  const options = isBtc ? BTC_TYPES.map((t) => ({ id: t.id, label: t.label })) : SOL_TYPES.map((t) => ({ id: t.id, label: t.label }));
  const current = isBtc ? prefs.btcAddressType : prefs.solAddressType;

  const [list, setList] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Derive every style's address for this network when the sheet opens.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    walletService.getSeed().then((seed) => {
      if (!live) return;
      const out: Record<string, string> = {};
      if (isBtc) for (const t of BTC_TYPES) out[t.id] = btcAddressFor(seed, chain, t.id);
      else for (const t of SOL_TYPES) out[t.id] = solAddressFor(seed, t.id);
      setList(out);
    }).catch(() => setList(null));
    return () => { live = false; };
  }, [visible, chain, isBtc]);

  const pick = async (id: string) => {
    if (id === current) return onClose();
    setBusy(id);
    try {
      prefs.set(isBtc ? { btcAddressType: id as typeof prefs.btcAddressType } : { solAddressType: id as typeof prefs.solAddressType });
      const addresses = await walletService.getAddresses(); // re-derive in the new style
      const { address, token, setSession } = useAppStore.getState();
      setSession(address ?? addresses.ethereum, addresses, token);
      onClose();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <View style={s.head}>
            <View style={{ width: 22 }} />
            <Text style={s.title}>Address</Text>
            <Pressable hitSlop={10} onPress={onClose}>
              <Feather name="x" size={22} color={colors.text} />
            </Pressable>
          </View>

          {options.map((t, i) => (
            <Pressable key={t.id} style={[s.row, i > 0 && s.divider]} onPress={() => pick(t.id)}>
              <Text style={s.rowText} numberOfLines={1}>
                <Text style={s.rowLabel}>{t.label}</Text>
                <Text style={s.rowAddr}>{list?.[t.id] ? `  (${mask(list[t.id])})` : ''}</Text>
              </Text>
              {busy === t.id ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : t.id === current ? (
                <View style={s.check}><Feather name="check" size={14} color="#fff" /></View>
              ) : null}
            </Pressable>
          ))}

          <View style={s.tips}>
            <Text style={s.tipsTitle}>Tips:</Text>
            <Text style={s.tip}>1. Each style is a different address with its own balance. Switch to view each one.</Text>
            <Text style={s.tip}>{isBtc ? '2. You can send coins between your own addresses of different formats.' : '2. Pick the style your other wallet uses to see the same SOL address there.'}</Text>
            <Text style={s.tip}>3. All of them come from the same recovery phrase, so nothing is lost when you switch.</Text>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 18 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  rowText: { flex: 1 },
  rowLabel: { color: colors.text, fontSize: 15, fontWeight: '700' },
  rowAddr: { color: colors.muted, fontSize: 13 },
  check: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  tips: { marginTop: 12, gap: 4 },
  tipsTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  tip: { color: colors.muted, fontSize: 12, lineHeight: 17 },
});
