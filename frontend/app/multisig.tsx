import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { adapterFor } from '../src/chains';
import { Body, Button, Card, Header, Input, Screen, SectionLabel } from '../src/components';
import { ChainChips } from '../src/components/ChainChips';
import { type Chain, getChain, txLink } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import {
  type Proposal, type SafeInfo, approvals, approveOnChain, createSafe, decodeInvite, decodeProposal, encodeInvite, encodeProposal,
  executeProposal, proposeOwnerChange, proposeTransfer, safeInfo, signProposal,
} from '../src/multisig/safe';
import { authenticate } from '../src/services/biometric';
import { walletService } from '../src/services/wallet.service';
import { useAppStore } from '../src/store';
import { type SavedSafe, proposalsFor, useMultisig } from '../src/store/multisig';
import { isValidAmount } from '../src/utils/validation';

const isEvm = (c: Chain) => c.family === 'evm';
const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;

/** Real money on mainnets: one extra, explicit confirmation before anything is sent. */
const confirmMainnet = (chain: Chain, what: string) => new Promise<boolean>((resolve) => {
  if (chain.testnet) return resolve(true);
  Alert.alert(`${chain.name} mainnet`, `${what} uses real ${chain.symbol} for gas and cannot be undone.`, [
    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
    { text: 'Continue', onPress: () => resolve(true) },
  ]);
});

export default function MultisigScreen() {
  const { safes, load } = useMultisig();
  const [open, setOpen] = useState<SavedSafe | null>(null);
  useEffect(() => { void load(); }, [load]);

  if (open) return <SafeView saved={open} onBack={() => setOpen(null)} />;
  return (
    <Screen>
      <Header title="Multisig wallets" />
      <Body color={colors.muted}>A shared wallet that needs approval from several owners (for example 2 of 3) before it can send. EVM chains use Safe contracts.</Body>
      <SectionLabel>Your multisig wallets</SectionLabel>
      {!safes.length ? <Body>None yet. Create one or add an existing Safe below.</Body> : safes.map((s) => (
        <Pressable key={s.chain + s.address} onPress={() => setOpen(s)}>
          <Card>
            <Text style={st.name}>{`${s.name} · ${getChain(s.chain).name}`}</Text>
            <Text style={st.muted}>{short(s.address)}</Text>
          </Card>
        </Pressable>
      ))}
      <CreateForm onDone={setOpen} />
      <AddExisting onDone={setOpen} />
    </Screen>
  );
}

function CreateForm({ onDone }: { onDone: (s: SavedSafe) => void }) {
  const me = useAppStore((s) => s.address) ?? '';
  const start = useAppStore((s) => s.chainId);
  const [chainId, setChainId] = useState(isEvm(getChain(start)) ? start : 'sepolia');
  const [name, setName] = useState('');
  const [owners, setOwners] = useState(me ? `${me}\n` : '');
  const [threshold, setThreshold] = useState('2');
  const [busy, setBusy] = useState<string | null>(null);
  const addSafe = useMultisig((s) => s.addSafe);

  const create = async () => {
    const chain = getChain(chainId);
    const list = owners.split(/[\s,]+/).filter(Boolean);
    if (!(await confirmMainnet(chain, 'Creating a Safe'))) return;
    if (!(await authenticate(`Create a ${threshold}-of-${list.length} multisig on ${chain.name}`))) return;
    setBusy('Creating the Safe on chain...');
    try {
      const { address } = await createSafe(chain, await walletService.getSeed(), list, Number(threshold));
      const saved = { chain: chainId, address, name: name.trim() || 'Multisig' };
      await addSafe(saved);
      onDone(saved);
    } catch (e: any) {
      Alert.alert('Not created', e.shortMessage ?? e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <SectionLabel>Create a new multisig</SectionLabel>
      <ChainChips value={chainId} onChange={setChainId} only={isEvm} />
      <Input value={name} onChangeText={setName} placeholder="Name (e.g. Team treasury)" maxLength={40} />
      <Input value={owners} onChangeText={setOwners} placeholder="Owner addresses, one per line" multiline autoCapitalize="none" autoCorrect={false} />
      <Input value={threshold} onChangeText={setThreshold} placeholder="Approvals needed" keyboardType="number-pad" />
      <Button label={busy ?? 'Create multisig'} disabled={!!busy} onPress={create} />
    </>
  );
}

function AddExisting({ onDone }: { onDone: (s: SavedSafe) => void }) {
  const [chainId, setChainId] = useState('sepolia');
  const [address, setAddress] = useState('');
  const addSafe = useMultisig((s) => s.addSafe);
  const me = (useAppStore((s) => s.address) ?? '').toLowerCase();
  const add = async () => {
    try {
      // An invite code carries the network and name; a plain address uses the selected network.
      const invite = address.trim().startsWith('safewallet:') ? decodeInvite(address) : null;
      const chain = getChain(invite?.chain ?? chainId);
      if (!isEvm(chain)) throw new Error('Unsupported network');
      const info = await safeInfo(chain, invite?.address ?? address.trim());
      const saved = { chain: chain.id, address: info.address, name: invite?.name ?? `Safe ${info.threshold}/${info.owners.length}` };
      await addSafe(saved);
      setAddress('');
      if (!info.owners.some((o) => o.toLowerCase() === me)) Alert.alert('Added', 'This wallet is not one of its owners, so you can view it but not approve payments.');
      onDone(saved);
    } catch (e: any) {
      Alert.alert('Not added', e.message);
    }
  };
  return (
    <>
      <SectionLabel>Join a multisig (invite code or address)</SectionLabel>
      <ChainChips value={chainId} onChange={setChainId} only={isEvm} />
      <Input value={address} onChangeText={setAddress} placeholder="Paste invite code, or Safe address 0x…" autoCapitalize="none" autoCorrect={false} />
      <Button label="Paste" variant="ghost" onPress={async () => setAddress(await Clipboard.getStringAsync())} />
      <Button label="Add" variant="ghost" disabled={!address.trim()} onPress={add} />
    </>
  );
}

function SafeView({ saved, onBack }: { saved: SavedSafe; onBack: () => void }) {
  const chain = getChain(saved.chain);
  const me = (useAppStore((s) => s.address) ?? '').toLowerCase();
  const { proposals, upsert, removeProposal, removeSafe } = useMultisig();
  const mine = proposalsFor(proposals, saved);
  const [info, setInfo] = useState<SafeInfo | null>(null);
  const [balance, setBalance] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, { count: number; byMe: boolean }>>({});
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [paste, setPaste] = useState('');
  const [newThreshold, setNewThreshold] = useState('');
  const [share, setShare] = useState<string | null>(null);
  const isInvite = !!share?.startsWith('safewallet:');
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const i = await safeInfo(chain, saved.address);
      setInfo(i);
      setBalance(await adapterFor(chain).balance(chain, i.address));
      const next: typeof counts = {};
      for (const p of proposalsFor(useMultisig.getState().proposals, saved)) {
        if (p.executedHash || p.tx.nonce < i.nonce) continue;
        const a = await approvals(chain, i, p);
        next[p.hash] = { count: a.count, byMe: a.signed.has(me) || a.onChain.has(me) };
      }
      setCounts(next);
    } catch (e: any) {
      Alert.alert('Could not load the Safe', e.message);
    }
  }, [chain, saved, me]);
  useEffect(() => { void refresh(); }, [refresh, proposals.length]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); await refresh(); } catch (e: any) { Alert.alert('Failed', e.shortMessage ?? e.message); } finally { setBusy(null); }
  };
  /** Next free nonce: after the Safe's current nonce and any proposals still pending. */
  const nextNonce = () => Math.max(info!.nonce, ...mine.filter((p) => !p.executedHash && p.tx.nonce >= info!.nonce).map((p) => p.tx.nonce + 1));
  const isOwner = !!info?.owners.some((o) => o.toLowerCase() === me);

  const propose = () => run('Preparing...', async () => {
    if (!isValidAmount(amount, chain.decimals)) throw new Error('Invalid amount');
    const p = await proposeTransfer(chain, saved.address, to.trim(), amount, nextNonce());
    const signed = isOwner ? await signProposal(chain, await walletService.getSeed(), p) : p;
    await upsert(signed);
    setTo(''); setAmount('');
  });

  const importText = (text: string) => run('Importing...', async () => {
    const p = decodeProposal(text);
    if (p.chain !== saved.chain || p.safe.toLowerCase() !== saved.address.toLowerCase()) throw new Error('This proposal is for a different Safe');
    await upsert(p);
    setPaste('');
  });

  const sign = (p: Proposal) => run('Signing...', async () => {
    if (!(await authenticate(`Approve: ${p.note}`))) return;
    await upsert(await signProposal(chain, await walletService.getSeed(), p));
  });

  const approveChain = (p: Proposal) => run('Approving on chain...', async () => {
    if (!(await confirmMainnet(chain, 'An on-chain approval'))) return;
    if (!(await authenticate(`Approve on chain: ${p.note}`))) return;
    await approveOnChain(chain, await walletService.getSeed(), p);
  });

  const execute = (p: Proposal) => run('Executing...', async () => {
    if (!(await confirmMainnet(chain, 'Executing'))) return;
    if (!(await authenticate(`Execute: ${p.note}`))) return;
    const { hash } = await executeProposal(chain, await walletService.getSeed(), info!, p);
    await upsert({ ...p, executedHash: hash });
  });

  const changeThreshold = () => run('Preparing...', async () => {
    const n = Number(newThreshold);
    if (!Number.isInteger(n) || n < 1 || n > info!.owners.length) throw new Error(`Enter 1 to ${info!.owners.length}`);
    const p = await proposeOwnerChange(chain, info!, { threshold: n }, nextNonce());
    await upsert(await signProposal(chain, await walletService.getSeed(), p));
    setNewThreshold('');
  });

  const pending = mine.filter((p) => !p.executedHash && (!info || p.tx.nonce >= info.nonce));
  const done = mine.filter((p) => p.executedHash);

  return (
    <Screen>
      <Header title={saved.name} right={<Pressable hitSlop={8} onPress={onBack}><Feather name="x" size={20} color={colors.text} /></Pressable>} />
      <Card>
        <Text style={st.name}>{chain.name}{chain.testnet ? ' (testnet)' : ''}</Text>
        <Text style={st.muted} selectable>{saved.address}</Text>
        {info ? (
          <>
            <Text style={st.big}>{balance ?? '…'} {chain.symbol}</Text>
            <Text style={st.muted}>{`${info.threshold} of ${info.owners.length} owners must approve · Safe ${info.version} · next #${info.nonce}`}</Text>
            {info.owners.map((o) => <Text key={o} style={st.owner}>{o.toLowerCase() === me ? `${short(o)} (you)` : short(o)}</Text>)}
            {!isOwner && <Body color={colors.danger}>You are not an owner. You can still collect signatures and execute.</Body>}
          </>
        ) : <Body>Loading…</Body>}
      </Card>
      <Button label="Invite owners" variant="ghost" onPress={() => setShare(encodeInvite(saved.chain, saved.address, saved.name))} />
      {busy && <Body color={colors.primary}>{busy}</Body>}

      <SectionLabel>Propose a payment</SectionLabel>
      <Body color={colors.muted}>{`To fund this wallet, send ${chain.symbol} to the Safe address above.`}</Body>
      <Input value={to} onChangeText={setTo} placeholder="Recipient 0x…" autoCapitalize="none" autoCorrect={false} />
      <Input value={amount} onChangeText={setAmount} placeholder={`Amount (${chain.symbol})`} keyboardType="decimal-pad" />
      <Button label={isOwner ? 'Propose and sign' : 'Propose'} disabled={!info || !!busy || !to || !amount} onPress={propose} />
      {isOwner && (
        <View style={st.row}>
          <View style={{ flex: 1 }}><Input value={newThreshold} onChangeText={setNewThreshold} placeholder="New approvals needed" keyboardType="number-pad" /></View>
          <View style={{ flex: 1 }}><Button label="Propose change" variant="ghost" disabled={!info || !!busy || !newThreshold} onPress={changeThreshold} /></View>
        </View>
      )}

      <SectionLabel>Received from a co-owner</SectionLabel>
      <Input value={paste} onChangeText={setPaste} placeholder="Paste a safetx:… code" autoCapitalize="none" autoCorrect={false} />
      <View style={st.row}>
        <View style={{ flex: 1 }}><Button label="Import" variant="ghost" disabled={!paste.trim() || !!busy} onPress={() => importText(paste)} /></View>
        <View style={{ flex: 1 }}><Button label="Paste" variant="ghost" onPress={async () => setPaste(await Clipboard.getStringAsync())} /></View>
      </View>

      <SectionLabel>Waiting for approval</SectionLabel>
      {!pending.length ? <Body>Nothing pending.</Body> : pending.map((p) => {
        const c = counts[p.hash];
        const ready = !!info && !!c && c.count >= info.threshold;
        const next = info?.nonce === p.tx.nonce;
        return (
          <Card key={p.hash}>
            <Text style={st.name}>{`#${p.tx.nonce} · ${p.note}`}</Text>
            <Text style={st.muted}>{info && c ? `${c.count} of ${info.threshold} approvals${c.byMe ? ' · you approved' : ''}` : 'Checking approvals…'}</Text>
            <View style={st.actions}>
              {isOwner && c && !c.byMe && <Button label="Sign" disabled={!!busy} onPress={() => sign(p)} />}
              {isOwner && c && !c.byMe && <Button label="Approve on chain" variant="ghost" disabled={!!busy} onPress={() => approveChain(p)} />}
              <Button label="Share" variant="ghost" onPress={() => setShare(encodeProposal(p))} />
              {(ready || (isOwner && c && c.count + (c.byMe ? 0 : 1) >= info!.threshold)) && (
                <Button label={next ? 'Execute' : `Execute #${info?.nonce} first`} disabled={!next || !!busy} onPress={() => execute(p)} />
              )}
              <Button label="Discard" variant="danger" onPress={() => Alert.alert('Discard this proposal?', 'It is only removed from this device. Co-owners can still execute it if they have enough approvals.', [
                { text: 'Cancel', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => void removeProposal(p.hash) },
              ])} />
            </View>
          </Card>
        );
      })}

      {!!done.length && <SectionLabel>Executed</SectionLabel>}
      {done.map((p) => (
        <Card key={p.hash}>
          <Text style={st.name}>{`#${p.tx.nonce} · ${p.note}`}</Text>
          <Text style={st.muted} selectable>{txLink(chain, p.executedHash!) || p.executedHash}</Text>
        </Card>
      ))}

      <Button label="Remove from this device" variant="danger" onPress={() => Alert.alert('Remove this multisig?', 'The Safe and its funds stay on chain. You can add it again by address.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { void removeSafe(saved); onBack(); } },
      ])} />

      <Modal visible={!!share} transparent animationType="fade" onRequestClose={() => setShare(null)}>
        <View style={st.backdrop}>
          <ScrollView contentContainerStyle={st.sheet}>
            <Text style={st.name}>{isInvite ? 'Invite owners' : 'Share with co-owners'}</Text>
            <Body color={colors.muted}>{isInvite
              ? 'Each owner pastes this under Multisig wallets → Join a multisig, and the wallet appears in their app. It holds only the network and address, no keys.'
              : 'They scan this or paste the text in their Multisig screen. It holds only the transaction and approvals, no keys.'}</Body>
            {share && share.length < 2000 && <View style={st.qr}><QRCode value={share} size={240} backgroundColor="#fff" color="#000" ecl="L" /></View>}
            <Text style={st.code} selectable numberOfLines={4}>{share}</Text>
            <Button label="Copy text" onPress={() => { void Clipboard.setStringAsync(share!); Alert.alert('Copied'); }} />
            <Button label="Close" variant="ghost" onPress={() => setShare(null)} />
          </ScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  actions: { gap: 8, marginTop: 8 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14 },
  big: { color: colors.text, fontWeight: '800', fontSize: 22, marginTop: 8 },
  muted: { color: colors.muted, fontSize: 12 },
  owner: { color: colors.text, fontSize: 12, fontFamily: 'monospace' },
  code: { color: colors.muted, fontSize: 11, fontFamily: 'monospace' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: colors.background, borderRadius: 16, padding: 20, gap: 12 },
  qr: { alignItems: 'center', backgroundColor: '#fff', padding: 12, borderRadius: 12 },
});
