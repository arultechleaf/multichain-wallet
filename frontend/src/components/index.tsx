import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TextInputProps, View } from 'react-native';
import { colors } from '../constants/theme';

export const Screen = ({ children }: { children: ReactNode }) => (
  <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
);
export const Title = ({ children }: { children: ReactNode }) => <Text style={s.title}>{children}</Text>;
export const Body = ({ children, color }: { children: ReactNode; color?: string }) => (
  <Text style={[s.body, color ? { color } : null]}>{children}</Text>
);
export const Card = ({ children }: { children: ReactNode }) => <View style={s.card}>{children}</View>;
export const Button = ({ label, onPress, disabled, variant = 'primary' }: { label: string; onPress: () => void; disabled?: boolean; variant?: 'primary' | 'ghost' | 'danger' }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    style={[s.button, variant === 'ghost' && s.ghost, variant === 'danger' && s.danger, disabled && { opacity: 0.45 }]}
  >
    <Text style={[s.buttonText, variant === 'primary' && { color: colors.onPrimary }, variant === 'danger' && { color: colors.danger }]}>{label}</Text>
  </Pressable>
);
export const Input = (p: TextInputProps) => <TextInput placeholderTextColor={colors.muted} style={s.input} {...p} />;
export const Loading = () => <ActivityIndicator color={colors.primary} />;

/** Back arrow + title, as on the Settings / Send / Wallet screens. */
export const Header = ({ title, right }: { title: string; right?: ReactNode }) => (
  <View style={s.header}>
    <Pressable style={s.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}>
      <Feather name="chevron-left" size={22} color={colors.text} />
    </Pressable>
    <Text style={[s.title, { flex: 1 }]}>{title}</Text>
    {right}
  </View>
);

export const SectionLabel = ({ children }: { children: ReactNode }) => <Text style={s.section}>{children}</Text>;

/** Rounded group of rows. */
export const Group = ({ children }: { children: ReactNode }) => <View style={s.group}>{children}</View>;

/** One settings-style row: label, optional value, chevron or switch. */
export const Row = ({ label, value, onPress, toggle, onToggle, color, last }: {
  label: string; value?: string; onPress?: () => void; toggle?: boolean; onToggle?: (v: boolean) => void; color?: string; last?: boolean;
}) => (
  <Pressable style={[s.row, !last && s.rowBorder]} onPress={onPress} disabled={!onPress}>
    <Text style={[s.rowLabel, color ? { color } : null]}>{label}</Text>
    {value !== undefined && <Text style={s.rowValue}>{value}</Text>}
    {toggle !== undefined ? (
      <Switch value={toggle} onValueChange={onToggle} trackColor={{ true: colors.primary, false: colors.border }} thumbColor="#fff" />
    ) : onPress ? (
      <Feather name="chevron-right" size={18} color={color ?? colors.muted} />
    ) : null}
  </Pressable>
);

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 14, paddingTop: 56, paddingBottom: 110 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 6, borderWidth: 1, borderColor: colors.border },
  button: { backgroundColor: colors.primary, paddingVertical: 16, borderRadius: 16, alignItems: 'center' },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  danger: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.dangerBorder },
  buttonText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  input: { backgroundColor: colors.surface, color: colors.text, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, fontSize: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 4 },
  back: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  section: { color: colors.muted, fontSize: 13, marginTop: 6, marginBottom: -4 },
  group: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, gap: 8, minHeight: 56 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rowLabel: { color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
  rowValue: { color: colors.muted, fontSize: 14 },
});
