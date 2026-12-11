import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { chainFromCaip2 } from '../src/chains/caip';
import { Body, Button, Card, Header, Input, Screen, SectionLabel } from '../src/components';
import { ChainChips } from '../src/components/ChainChips';
import { colors } from '../src/constants/theme';
import { useAppStore } from '../src/store';
import { type Contact, useContacts } from '../src/store/contacts';

export default function ContactsScreen() {
  const { items, save, remove } = useContacts();
  const [chainId, setChainId] = useState(useAppStore.getState().chainId);
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');

  const add = () => save(chainId, address, label).then(
    () => { setLabel(''); setAddress(''); },
    (e) => Alert.alert('Not saved', e.message),
  );
  const ask = (c: Contact) => Alert.alert(`Remove ${c.label}?`, c.address, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => void remove(c) },
  ]);

  return (
    <Screen>
      <Header title="Address book" />
      <ChainChips value={chainId} onChange={setChainId} />
      <Input value={label} onChangeText={setLabel} placeholder="Name" maxLength={40} />
      <Input value={address} onChangeText={setAddress} placeholder="Address" autoCapitalize="none" autoCorrect={false} />
      <Button label="Save" disabled={!label.trim() || !address.trim()} onPress={add} />
      <SectionLabel>Saved addresses</SectionLabel>
      {!items.length ? <Body>No saved addresses yet.</Body> : items.map((c) => (
        <Card key={c.chain + c.address}>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{`${c.label} · ${chainFromCaip2(c.chain)?.name ?? c.chain}`}</Text>
              <Text style={s.addr} selectable>{c.address}</Text>
            </View>
            <Pressable hitSlop={8} onPress={() => ask(c)}><Feather name="trash-2" size={18} color={colors.danger} /></Pressable>
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14 },
  addr: { color: colors.muted, fontSize: 12 },
});
