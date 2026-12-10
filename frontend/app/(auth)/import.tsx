import { usePreventScreenCapture } from 'expo-screen-capture';
import { useState } from 'react';
import { Body, Button, Input, Screen, Title } from '../../src/components';
import { colors } from '../../src/constants/theme';
import { useSession } from '../../src/hooks/useSession';
import { walletService } from '../../src/services/wallet.service';

export default function ImportScreen() {
  usePreventScreenCapture(); // no screenshots / recording of the typed phrase
  const [phrase, setPhrase] = useState('');
  const { start, error, busy } = useSession();
  const valid = walletService.isValidPhrase(phrase);
  return (
    <Screen>
      <Title>Import wallet</Title>
      <Body>Enter your 12 or 24 word recovery phrase.</Body>
      <Input multiline autoCapitalize="none" autoCorrect={false} placeholder="word1 word2 ..." value={phrase} onChangeText={setPhrase} />
      {phrase.length > 0 && !valid && <Body color={colors.danger}>Not a valid recovery phrase yet</Body>}
      {error && <Body color={colors.danger}>{error}</Body>}
      <Button label={busy ? 'Importing...' : 'Import'} disabled={!valid || busy} onPress={() => start(phrase)} />
    </Screen>
  );
}
