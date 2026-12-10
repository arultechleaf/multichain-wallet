import { useState } from 'react';
import { Body, Button, Card, Input, Loading, Screen, Title } from '../../src/components';
import { PROOF_REGISTRY } from '../../src/constants/config';
import { colors } from '../../src/constants/theme';
import { useRemote } from '../../src/hooks/useRemote';
import { authenticate } from '../../src/services/biometric';
import { chainService } from '../../src/services/chain.service';
import { proofsService } from '../../src/services/proofs.service';
import { useAppStore } from '../../src/store';
import { formatDate } from '../../src/utils/format';

/** Hash some text, optionally anchor it on-chain, and keep a record in the backend. */
export default function ProofsScreen() {
  const token = useAppStore((s) => s.token);
  const { data, error, loading, reload } = useRemote(() => (token ? proofsService.list() : Promise.resolve([])), [token]);
  const [text, setText] = useState('');
  const [label, setLabel] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const hash = text ? proofsService.hashText(text) : null;

  const save = async () => {
    if (!hash) return;
    try {
      let txHash: string | undefined;
      if (PROOF_REGISTRY.address) {
        if (!(await authenticate('Anchor proof on-chain'))) return;
        setStatus('Anchoring on-chain...');
        txHash = await chainService.anchorProof(hash);
      }
      await proofsService.create({ hash, label: label || undefined, txHash });
      setStatus(txHash ? `Anchored: ${txHash}` : 'Saved (off-chain: registry not configured)');
      setText('');
      setLabel('');
      reload();
    } catch (e: any) {
      setStatus(e.shortMessage ?? e.message);
    }
  };

  return (
    <Screen>
      <Title>Proofs</Title>
      <Body>Create a tamper-proof fingerprint (hash) of any text.</Body>
      <Input placeholder="Label (optional)" value={label} onChangeText={setLabel} />
      <Input placeholder="Text to prove" multiline value={text} onChangeText={setText} />
      {hash && <Body>{hash}</Body>}
      <Button label="Create proof" disabled={!hash || !token} onPress={save} />
      {status && <Body>{status}</Body>}
      {loading && <Loading />}
      {error && <Body color={colors.danger}>{error}</Body>}
      {data?.map((p) => (
        <Card key={p.id}>
          <Body color={colors.text}>{p.label ?? 'Untitled'}</Body>
          <Body>{p.hash}</Body>
          <Body>{`${p.txHash ? 'On-chain' : 'Off-chain'} · ${formatDate(p.createdAt)}`}</Body>
        </Card>
      ))}
    </Screen>
  );
}
