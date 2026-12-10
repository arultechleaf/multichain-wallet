import { useEffect } from 'react';
import { Body, Button, Screen, Title } from '../../src/components';
import { colors } from '../../src/constants/theme';
import { useSession } from '../../src/hooks/useSession';
import { authenticate } from '../../src/services/biometric';
import { usePrefs } from '../../src/store/prefs';

export default function UnlockScreen() {
  const { start, error, busy } = useSession();
  const unlock = async () => {
    await usePrefs.getState().load();
    const ask = usePrefs.getState().biometricUnlock;
    if (!ask || (await authenticate('Unlock ProofChain Wallet'))) await start();
  };
  useEffect(() => { unlock(); }, []);
  return (
    <Screen>
      <Title>ProofChain Wallet</Title>
      <Body>Unlock to continue.</Body>
      {error && <Body color={colors.danger}>{error}</Body>}
      <Button label={busy ? 'Unlocking...' : 'Unlock'} disabled={busy} onPress={unlock} />
    </Screen>
  );
}
