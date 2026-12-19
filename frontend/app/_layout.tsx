import 'react-native-get-random-values';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { colors } from '../src/constants/theme';
import { AiFab } from '../src/components/AiChat';
import { WebVaultGate } from '../src/components/WebVaultGate';

// Native window colour (shows during screen transitions and behind the keyboard).
SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <WebVaultGate>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
        <AiFab />
      </WebVaultGate>
    </>
  );
}
