import { Feather } from '@expo/vector-icons';
import { Tabs, router } from 'expo-router';
import { ColorValue, Pressable, StyleSheet, View } from 'react-native';
import { colors } from '../../src/constants/theme';
import { useBalance } from '../../src/hooks/useBalance';
import { useReceiveAlerts } from '../../src/hooks/useReceiveAlerts';

const icon = (name: keyof typeof Feather.glyphMap) => ({ color, size }: { color: ColorValue; size: number }) => (
  <Feather name={name} size={size - 2} color={color as string} />
);

/** Raised lavender button in the middle of the tab bar: opens the QR scanner. */
const ScanButton = () => (
  <View style={s.scanWrap}>
    <Pressable style={s.scan} onPress={() => router.push('/scan')}>
      <Feather name="maximize" size={22} color={colors.onPrimary} />
    </Pressable>
  </View>
);

/** Keeps the balance live on every tab, so Activity updates too. */
function BalanceWatcher() {
  useBalance();
  return null;
}

export default function TabsLayout() {
  useReceiveAlerts(); // runs while signed in: notifies on new incoming transfers
  return (
    <>
    <BalanceWatcher />
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: s.bar,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity', tabBarIcon: icon('activity') }} />
      <Tabs.Screen name="scan-tab" options={{ title: '', tabBarButton: () => <ScanButton /> }} />
      <Tabs.Screen name="proofs" options={{ title: 'Proofs', tabBarIcon: icon('shield') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('sliders') }} />
    </Tabs>
    </>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute', left: 14, right: 14, bottom: 14, height: 70, borderRadius: 24,
    backgroundColor: colors.surface, borderTopWidth: 0, borderWidth: 1, borderColor: colors.border, paddingTop: 8, paddingBottom: 10,
  },
  scanWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scan: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
