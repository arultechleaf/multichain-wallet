import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../../src/components';
import { colors } from '../../src/constants/theme';

/** First screen for new users: choose create or import (Trust Wallet style). */
export default function WelcomeScreen() {
  return (
    <View style={s.screen}>
      <View style={s.hero}>
        <Image source={require('../../assets/a_logo.svg')} style={s.logo} contentFit="contain" />
        <Text style={s.title}>ProofChain Wallet</Text>
        <Text style={s.subtitle}>One secure wallet for all your chains.{'\n'}Private, self-custody, and easy to use.</Text>
      </View>

      <View style={s.actions}>
        <Button label="Create new wallet" onPress={() => router.push('/(auth)/create')} />
        <Button label="I already have a wallet" variant="ghost" onPress={() => router.push('/(auth)/import')} />
        <Text style={s.terms}>By continuing, you agree that you alone control your recovery phrase.</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 24, paddingTop: 64, justifyContent: 'space-between' },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  logo: { width: 160, height: 155, marginBottom: 12 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  actions: { gap: 12, paddingBottom: 24 },
  terms: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 4 },
});
