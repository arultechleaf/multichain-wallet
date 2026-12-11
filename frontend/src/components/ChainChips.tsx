import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { CHAINS } from '../constants/chains';
import { colors } from '../constants/theme';

/** Horizontal network picker. */
export const ChainChips = ({ value, onChange }: { value: string; onChange: (id: string) => void }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
    {CHAINS.map((c) => (
      <Pressable key={c.id} onPress={() => onChange(c.id)} style={[s.chip, c.id === value && s.on]}>
        <Text style={[s.text, c.id === value && { color: colors.onPrimary }]}>{c.name}</Text>
      </Pressable>
    ))}
  </ScrollView>
);

const s = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  text: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
