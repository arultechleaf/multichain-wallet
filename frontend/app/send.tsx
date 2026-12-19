import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { FeeChoice, FeeOption, FeeSpeed } from '../src/chains/types';
import { Body, Button, Header, Screen } from '../src/components';
import { CoinIcon } from '../src/components/CoinIcon';
import { SentAnimation } from '../src/components/SentAnimation';
import { getChain, txLink } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { useBalance } from '../src/hooks/useBalance';
import { usePrice } from '../src/hooks/usePrice';
import { usePreview } from '../src/hooks/usePreview';
import { useSend } from '../src/hooks/useSend';
import { chainService } from '../src/services/chain.service';
import { useAppStore, useChainAddress } from '../src/store';
import { contactsFor, findContact, useContacts } from '../src/store/contacts';
import { useHistory } from '../src/hooks/useHistory';
import { checkAddress, riskText } from '../src/utils/addressCheck';
import { formatAmount, shortAddress } from '../src/utils/format';
import { useFiat } from '../src/hooks/useFx';
import { isValidAmount } from '../src/utils/validation';

const LABEL: Record<FeeSpeed, string> = { slow: 'Slow', avg: 'Avg', fast: 'Fast' };

/** Rounds down to `d` decimals so MAX never exceeds the balance. */
const floor = (n: number, d: number) => {
  if (n <= 0) return '0';
  const f = 10 ** Math.min(d, 8);
  return (Math.floor(n * f) / f).toFixed(Math.min(d, 8)).replace(/\.?0+$/, '');
};

const trim8 = (n: string) => Number(n).toFixed(8).replace(/\.?0+$/, '');

export default function SendScreen() {
  const params = useLocalSearchParams<{ to?: string; amount?: string }>();
  const { chainId, status, busy, send, sentHash } = useSend();
  const from = useChainAddress();
  const chain = getChain(chainId);
  const { balance } = useBalance();
  const { price } = usePrice(chain.coingeckoId);
  const { value: fiat, money, currency } = useFiat();

  const [to, setTo] = useState(params.to ?? '');
  const [amount, setAmount] = useState(params.amount ?? '');
  const [options, setOptions] = useState<FeeOption[] | null>(null);
  const [speed, setSpeed] = useState<FeeSpeed | 'custom'>('avg');
  const [custom, setCustom] = useState('');
  const [fee, setFee] = useState<string | null>(null);
  const [feeErr, setFeeErr] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  /** Bitcoin only: Replace-By-Fee, so a stuck transaction can be re-sent with a higher fee. */
  const [rbf, setRbf] = useState(false);
  const [ackRisk, setAckRisk] = useState(false);
  const [typed, setTyped] = useState('');
  const addresses = useAppStore((st) => st.addresses);
  const history = useHistory();
  const contacts = useContacts();
  const [label, setLabel] = useState('');

  useEffect(() => {
    if (params.to) setTo(params.to);
    if (params.amount) setAmount(params.amount);
  }, [params.to, params.amount]);

  // Fee presets (Bitcoin: sat/vB from mempool.space, EVM: gwei); null on fixed-fee chains.
  useEffect(() => {
    setOptions(null);
    chainService.feeOptions(chainId).then(setOptions).catch(() => setOptions(null));
  }, [chainId]);

  const isBtc = chain.family === 'bitcoin';
  const choice: FeeChoice | undefined =
    speed === 'custom' ? (Number(custom) > 0 ? { custom: Number(custom), rbf: isBtc && rbf } : undefined) : { speed, rbf: isBtc && rbf };

  const addr = to.trim();
  const validTo = !!addr && chainService.isValidAddress(chainId, addr);
  const validAmount = isValidAmount(amount, chain.decimals);
  const over = validAmount && balance !== null && Number(amount) + Number(fee ?? 0) > Number(balance);
  const saved = contactsFor(contacts.items, chain);
  const contact = findContact(contacts.items, chain, addr);
  const { preview, error: previewErr } = usePreview(review && !sentHash, chainId, from, addr, amount, choice);
  // Address poisoning / first-time / self checks.
  const risk = validTo ? checkAddress(addr, Object.values(addresses), [...saved.map((c) => c.address), ...history.items.map((x) => x.counterparty)], chain.family === 'evm') : null;
  const riskMsg = risk ? riskText(risk) : null;
  useEffect(() => setAckRisk(false), [addr]);
  // Large send: more than half the balance must be confirmed by typing the amount.
  const large = validAmount && balance !== null && Number(balance) > 0 && Number(amount) > Number(balance) / 2;
  const typedOk = !large || typed.trim() === amount.trim();
  useEffect(() => setTyped(''), [amount, review]);

  // Live fee for the current address / amount / speed (debounced).
  useEffect(() => {
    setFee(null);
    setFeeErr(null);
    if (!from || !validTo || !validAmount || (speed === 'custom' && !choice)) return;
    let live = true;
    const t = setTimeout(() => {
      chainService.estimateFee(chainId, from, addr, amount, choice)
        .then((f) => live && setFee(String(f)))
        .catch((e) => live && setFeeErr(e?.shortMessage ?? e?.message ?? 'Fee estimate failed'));
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [addr, amount, chainId, from, speed, custom, validTo, validAmount, rbf]);

  const saveContact = () =>
    contacts.save(chainId, addr, label).then(() => setLabel(''), (e) => Alert.alert('Not saved', e.message));
  const paste = async () => setTo((await Clipboard.getStringAsync()).trim());

  const max = async () => {
    if (!from || balance === null) return;
    const bal = Number(balance);
    try {
      // Fee for a small transfer to ourselves; padded because a bigger amount can cost more (Bitcoin inputs).
      const probe = floor(bal / 10, chain.decimals) || '0.00001';
      const f = Number(await chainService.estimateFee(chainId, from, validTo ? addr : from, probe, choice));
      const pad = chain.family === 'bitcoin' ? 1.5 : 1.05;
      setAmount(floor(bal - f * pad, chain.decimals));
    } catch {
      setAmount(floor(bal, chain.decimals));
    }
  };

  // ---------- Sent ----------
  if (sentHash) {
    const link = txLink(chain, sentHash);
    return (
      <Screen>
        <Header title="Sent" />
        <SentAnimation>
          <Text style={s.sentLabel}>Sent successfully</Text>
          <Text style={s.big}>{`${amount} ${chain.symbol}`}</Text>
          {fiat(amount, price) ? <Body>{`≈ ${fiat(amount, price)}`}</Body> : null}
          <Body>{`to ${shortAddress(addr)}`}</Body>
          <Text style={s.hash} selectable>{sentHash}</Text>
        </SentAnimation>
        {link ? <Button label="View on explorer" variant="ghost" onPress={() => Linking.openURL(link)} /> : null}
        <Button label="Done" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  // ---------- Review ----------
  if (review) {
    const total = Number(amount) + Number(fee ?? 0);
    return (
      <Screen>
        <Header title="Review" />
        <View style={s.center}>
          <CoinIcon chain={chain} size={64} />
          <Text style={s.big}>{`${amount} ${chain.symbol}`}</Text>
          {fiat(amount, price) ? <Body>{`≈ ${fiat(amount, price)}`}</Body> : null}
        </View>
        <View style={s.box}>
          <Line label="To" value={contact ? `${contact.label}\n${addr}` : addr} />
          <Line label="Network" value={chain.name} />
          {isBtc ? <Line label="Replace-By-Fee" value={rbf ? 'On' : 'Off'} /> : null}
          <Line label="Network fee" value={fee ? `${Number(fee).toFixed(8).replace(/0+$/, '')} ${chain.symbol}${fiat(fee, price) ? ` (≈ ${fiat(fee, price)})` : ''}` : '...'} />
          <Line label="Total" value={`${total.toFixed(8).replace(/\.?0+$/, '')} ${chain.symbol}`} strong />
        </View>
        {preview ? (
          <View style={s.box}>
            <Line label="Balance now" value={`${trim8(preview.before)} ${chain.symbol}`} />
            <Line label="Balance after" value={`${trim8(preview.after)} ${chain.symbol}`} />
            <Line label="Most that can leave" value={`${trim8(preview.maxSpend)} ${chain.symbol}`} strong />
            <Text style={s.muted}>{preview.simulated ? 'Simulated on the network before signing.' : `Checked against your balance. ${chain.name} payments can't be simulated right now.`}</Text>
          </View>
        ) : !previewErr ? <ActivityIndicator color={colors.primary} /> : null}
        {preview?.warnings.map((w) => <View key={w} style={[s.risk, s.riskWarn]}><Text style={[s.riskText, { color: colors.warning }]}>{w}</Text></View>)}
        {preview?.problem || previewErr ? <Text style={s.err}>{preview?.problem ?? previewErr}</Text> : null}
        {large ? (
          <View style={[s.risk, s.riskWarn]}>
            <Text style={[s.riskText, { fontWeight: '700', color: colors.warning }]}>{`Large transfer: more than half of your ${chain.symbol} balance. Type ${amount} to confirm.`}</Text>
            <TextInput style={s.input} value={typed} onChangeText={(v) => setTyped(v.replace(',', '.'))} placeholder={amount} placeholderTextColor={colors.muted} keyboardType="decimal-pad" />
          </View>
        ) : null}
        {status && <Body color={status.startsWith('Sent') ? colors.success : colors.danger}>{status}</Body>}
        <Button label={busy ? 'Sending...' : 'Confirm & send'} disabled={busy || !fee || !typedOk || !preview || !!preview.problem} onPress={() => send(addr, amount, choice)} />
        <Button label="Edit" variant="ghost" disabled={busy} onPress={() => setReview(false)} />
      </Screen>
    );
  }

  // ---------- Form ----------
  return (
    <Screen>
      <Header title={`Send ${chain.symbol}`} />
      <View style={[s.center, { marginVertical: 8 }]}><CoinIcon chain={chain} size={72} /></View>

      <View style={s.labelRow}>
        <Text style={s.label}>Recipient</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip icon="clipboard" label="Paste" onPress={paste} />
          <Chip icon="maximize" label="Scan" onPress={() => router.push('/scan')} />
        </View>
      </View>
      <TextInput
        style={[s.input, addr && !validTo && { borderColor: colors.danger }]}
        placeholder={`${chain.name} address`}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        value={to}
        onChangeText={setTo}
      />
      {!addr && saved.length ? (
        <View style={s.contacts}>
          {saved.map((c) => <Chip key={c.address} icon="user" label={`${c.label} ${shortAddress(c.address)}`} onPress={() => setTo(c.address)} />)}
        </View>
      ) : null}
      {contact ? <Text style={[s.muted, { color: colors.success, fontWeight: '700' }]}>{`${contact.label} (address book)`}</Text> : null}
      {validTo && !contact && risk?.level !== 'danger' ? (
        <View style={s.saveRow}>
          <TextInput style={[s.input, { flex: 1, padding: 12 }]} value={label} onChangeText={setLabel} maxLength={40} placeholder="Save to address book as..." placeholderTextColor={colors.muted} />
          <Chip icon="bookmark" label="Save" onPress={saveContact} />
        </View>
      ) : null}
      {addr && !validTo ? <Text style={s.err}>{`Not a valid ${chain.name} address`}</Text> : null}
      {risk && riskMsg ? (
        <View style={[s.risk, risk.level === 'danger' ? s.riskDanger : risk.level === 'warn' ? s.riskWarn : s.riskInfo]}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Feather name={risk.level === 'info' ? 'info' : 'alert-triangle'} size={16} color={risk.level === 'danger' ? colors.danger : risk.level === 'warn' ? colors.warning : colors.primary} />
            <Text style={[s.riskText, risk.level === 'danger' && { color: colors.danger }]}>{riskMsg}</Text>
          </View>
          {risk.level === 'danger' ? (
            <Pressable style={s.ackRow} onPress={() => setAckRisk((v) => !v)}>
              <View style={[s.checkSm, ackRisk && s.checkOn]}>{ackRisk ? <Feather name="check" size={12} color={colors.onPrimary} /> : null}</View>
              <Text style={[s.riskText, { fontWeight: '700' }]}>I checked the full address with the recipient</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={s.labelRow}>
        <Text style={s.label}>Transfer amount</Text>
        <Text style={s.muted}>{fiat(amount, price) || money(0)}</Text>
      </View>
      <View style={s.amountBox}>
        <View style={s.amountRow}>
          <TextInput
            style={s.amountInput}
            placeholder="0"
            placeholderTextColor={colors.muted}
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(v) => setAmount(v.replace(',', '.'))}
          />
          <View style={s.divider} />
          <Pressable style={s.maxBtn} onPress={max}><Text style={s.maxText}>MAX</Text></Pressable>
        </View>
        <View style={s.available}>
          <Feather name="credit-card" size={16} color={colors.primary} />
          <Text style={[s.label, { flex: 1, fontSize: 14 }]}>Available</Text>
          {balance === null ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={s.availText}>{`${formatAmount(balance, 8)} ${chain.symbol}`}</Text>}
        </View>
      </View>
      {over ? <Text style={s.err}>Amount plus fee is more than your balance</Text> : null}

      <Text style={s.label}>Fee</Text>
      {options ? (
        <>
          <View style={s.fees}>
            {options.map((o) => (
              <FeeCard key={o.speed} on={speed === o.speed} title={LABEL[o.speed]} rate={`${o.rate < 1 ? o.rate.toFixed(2) : Math.round(o.rate)} ${o.unit}`} eta={o.eta} onPress={() => setSpeed(o.speed)} />
            ))}
            <FeeCard on={speed === 'custom'} title="Custom" onPress={() => setSpeed('custom')} />
          </View>
          {speed === 'custom' && (
            <TextInput
              style={s.input}
              placeholder={`Fee rate (${options[0]?.unit})`}
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              value={custom}
              onChangeText={setCustom}
            />
          )}
          <Text style={s.muted}>{chain.family === 'bitcoin' ? 'Data from mempool.space' : 'Gas price from the network'}</Text>
        </>
      ) : (
        <Text style={s.muted}>Fixed network fee on this chain.</Text>
      )}
      {fee ? (
        <Text style={s.feeLine}>{`Network fee ~${Number(fee).toFixed(8).replace(/\.?0+$/, '')} ${chain.symbol}${fiat(fee, price) ? ` (≈ ${fiat(fee, price)})` : ''}`}</Text>
      ) : feeErr ? <Text style={s.err} numberOfLines={3}>{feeErr}</Text> : null}
      {chain.testnet ? <Text style={s.muted}>{`Testnet coins have no real value; ${currency} uses the mainnet price.`}</Text> : null}

      {isBtc ? (
        <View style={s.rbfRow}>
          <Text style={s.label}>RBF</Text>
          <Pressable hitSlop={8} onPress={() => Alert.alert('Replace-By-Fee (RBF)', 'Marks this Bitcoin transaction as replaceable. If it gets stuck because the fee was too low, it can be re-sent with a higher fee. Recipients may wait for 1 confirmation before trusting it.')}>
            <Feather name="help-circle" size={18} color={colors.primary} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => setRbf((v) => !v)} style={[s.check, rbf && s.checkOn]} hitSlop={8}>
            {rbf ? <Feather name="check" size={16} color={colors.onPrimary} /> : null}
          </Pressable>
        </View>
      ) : null}

      <View style={{ height: 8 }} />
      <Button label="Next" disabled={!validTo || !validAmount || !fee || over || (risk?.level === 'danger' && !ackRisk)} onPress={() => setReview(true)} />
    </Screen>
  );
}

function Chip({ icon, label, onPress }: { icon: keyof typeof Feather.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable style={s.chip} onPress={onPress}>
      <Feather name={icon} size={15} color={colors.primary} />
      <Text style={s.chipText}>{label}</Text>
    </Pressable>
  );
}

function FeeCard({ on, title, rate, eta, onPress }: { on: boolean; title: string; rate?: string; eta?: string; onPress: () => void }) {
  return (
    <Pressable style={[s.feeCard, on && s.feeOn]} onPress={onPress}>
      <View style={s.feeTop}>
        <Text style={[s.feeTitle, on && { color: colors.onPrimary }]}>{title}</Text>
        {rate ? <Text style={[s.feeRate, on && { color: colors.onPrimary }]}>{rate}</Text> : null}
      </View>
      {eta ? <Text style={[s.feeEta, on && { color: colors.onPrimary, borderTopColor: 'rgba(255,255,255,0.35)' }]}>{eta}</Text> : null}
    </Pressable>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.line}>
      <Text style={s.muted}>{label}</Text>
      <Text style={[s.lineValue, strong && { fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', gap: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  label: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: 13 },
  err: { color: colors.danger, fontSize: 13 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  input: { backgroundColor: colors.surface, color: colors.text, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, fontSize: 15 },
  amountBox: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 12 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amountInput: { flex: 1, color: colors.text, fontSize: 28, fontWeight: '700', paddingVertical: 4 },
  divider: { width: 1, height: 32, backgroundColor: colors.border },
  maxBtn: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  maxText: { color: colors.onPrimary, fontWeight: '800' },
  available: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 },
  availText: { color: colors.text, fontWeight: '600' },
  fees: { flexDirection: 'row', gap: 8 },
  feeCard: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface, minHeight: 84, justifyContent: 'center' },
  feeOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  feeTop: { alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 4 },
  feeTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  feeRate: { color: colors.muted, fontSize: 12 },
  feeEta: { color: colors.muted, fontSize: 10, textAlign: 'center', borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 5, paddingHorizontal: 2 },
  feeLine: { color: colors.text, fontSize: 13 },
  box: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineValue: { color: colors.text, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  big: { color: colors.text, fontSize: 28, fontWeight: '800' },
  sentLabel: { color: colors.success, fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
  done: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  hash: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  rbfRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  check: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.primary },
  checkSm: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  risk: { borderRadius: 12, padding: 12, gap: 10 },
  riskDanger: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: colors.dangerBorder },
  riskWarn: { backgroundColor: '#FFFBEB' },
  riskInfo: { backgroundColor: colors.tint },
  riskText: { flex: 1, fontSize: 12, color: colors.text, lineHeight: 17 },
  contacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ackRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
