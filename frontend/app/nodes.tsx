import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { caip2 } from '../src/chains/caip';
import { hostOf } from '../src/chains/http';
import { type NodeStatus, normalizeNodeUrl } from '../src/chains/nodes';
import { Button, Card, Header, Input, Loading, Screen, SectionLabel } from '../src/components';
import { ChainChips } from '../src/components/ChainChips';
import { getChain } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { useNodeStatus } from '../src/hooks/useNodeStatus';
import { useAppStore } from '../src/store';
import { NODE_TRUST_TEXT, useNodes } from '../src/store/nodes';

const STATE: Record<NodeStatus['state'], { text: string; color: string }> = {
  ok: { text: 'In sync', color: colors.success },
  behind: { text: 'Behind', color: colors.warning },
  'wrong-chain': { text: 'Wrong network', color: colors.danger },
  down: { text: 'Not reachable', color: colors.danger },
};

export default function NodesScreen() {
  const [chainId, setChainId] = useState(useAppStore.getState().chainId);
  const chain = getChain(chainId);
  const { custom, add, remove } = useNodes();
  const { nodes, refresh } = useNodeStatus(chainId);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); await refresh(); } catch (e: any) { Alert.alert('Node not saved', e.message); } finally { setBusy(false); }
  };
  /** Trust is asked once for each URL the user adds. */
  const confirmAdd = () => {
    let clean: string;
    try { clean = normalizeNodeUrl(url); } catch (e: any) { Alert.alert('Check the address', e.message); return; }
    Alert.alert(`Trust ${hostOf(clean)}?`, NODE_TRUST_TEXT, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'I trust this node', onPress: () => run(async () => { await add(chainId, clean); setUrl(''); }) },
    ]);
  };

  return (
    <Screen>
      <Header title="Network nodes" />
      <ChainChips value={chainId} onChange={setChainId} />
      <Text style={s.small}>{caip2(chain)}</Text>
      {!nodes ? <Loading /> : nodes.map((n) => (
        <Card key={n.url}>
          <View style={s.row}>
            <Text style={s.host} numberOfLines={1}>{hostOf(n.url)}{n.custom ? ' (yours)' : ''}</Text>
            <Text style={[s.state, { color: STATE[n.state].color }]}>{STATE[n.state].text}</Text>
          </View>
          <Text style={s.small}>
            {n.height !== undefined ? `${n.latencyMs} ms · block ${n.height}${n.behind ? ` · ${n.behind} behind` : ''}` : n.error}
          </Text>
        </Card>
      ))}
      <Text style={s.small}>If a node fails, the wallet moves to the next one by itself.</Text>

      <SectionLabel>{`Your own ${chain.name} node`}</SectionLabel>
      {custom[chainId] ? (
        <>
          <Text style={s.small}>{`${hostOf(custom[chainId])} is used first; public nodes are the backup.`}</Text>
          <Button label="Remove my node" variant="danger" disabled={busy} onPress={() => run(() => remove(chainId))} />
        </>
      ) : (
        <>
          <Input value={url} onChangeText={setUrl} placeholder="https://node.example.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          <Button label={busy ? 'Checking...' : 'Check and use'} disabled={busy || !url.trim()} onPress={confirmAdd} />
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  host: { color: colors.text, fontWeight: '700', fontSize: 14, flex: 1 },
  state: { fontSize: 13, fontWeight: '700' },
  small: { color: colors.muted, fontSize: 12 },
});
