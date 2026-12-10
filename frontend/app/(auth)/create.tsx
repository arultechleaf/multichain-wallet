import { router } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useMemo, useState } from 'react';
import { Body, Button, Card, Input, Screen, Title } from '../../src/components';
import { colors } from '../../src/constants/theme';
import { useSession } from '../../src/hooks/useSession';
import { walletService } from '../../src/services/wallet.service';

/** Step 1: show new phrase. Step 2: confirm 3 random words. */
export default function CreateScreen() {
  usePreventScreenCapture(); // no screenshots / recording of the phrase
  const phrase = useMemo(() => walletService.generatePhrase(), []);
  const words = phrase.split(' ');
  const checks = useMemo(() => [...new Set([2, 6, 10].map((i) => i + Math.floor(Math.random() * 2)))], []);
  const [step, setStep] = useState<1 | 2>(1);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const { start, error, busy } = useSession();
  const correct = checks.every((i) => answers[i]?.trim().toLowerCase() === words[i]);

  if (step === 1) {
    return (
      <Screen>
        <Title>Your recovery phrase</Title>
        <Body>Write these 12 words down in order and keep them offline. Anyone with them controls your funds.</Body>
        <Card>
          <Body color={colors.text}>{words.map((w, i) => `${i + 1}. ${w}`).join('   ')}</Body>
        </Card>
        <Button label="I've written it down" onPress={() => setStep(2)} />
        <Button label="Back" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Confirm your phrase</Title>
      {checks.map((i) => (
        <Input key={i} placeholder={`Word #${i + 1}`} autoCapitalize="none" value={answers[i] ?? ''} onChangeText={(v) => setAnswers((a) => ({ ...a, [i]: v }))} />
      ))}
      {error && <Body color={colors.danger}>{error}</Body>}
      <Button label={busy ? 'Creating...' : 'Create wallet'} disabled={!correct || busy} onPress={() => start(phrase)} />
      <Button label="Back" variant="ghost" onPress={() => setStep(1)} />
    </Screen>
  );
}
