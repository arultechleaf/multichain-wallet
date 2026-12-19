import { type ReactNode, useState } from 'react';
import { Platform } from 'react-native';
import { colors } from '../constants/theme';
import { webVault } from '../services/web-vault';
import { Body, Button, Input, Screen, Title } from './index';

/**
 * Web only: asks for the browser vault password before the app touches any stored data.
 * On phones it renders the app directly (the Keychain/Keystore protects the data there).
 */
export function WebVaultGate({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(Platform.OS !== 'web' || webVault.unlocked());
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (open) return <>{children}</>;

  const isNew = !webVault.exists();
  const submit = async () => {
    setError(null);
    if (isNew && pw !== pw2) return setError('The passwords do not match');
    setBusy(true);
    try {
      await (isNew ? webVault.create(pw) : webVault.unlock(pw));
      setOpen(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const forget = () => {
    if (window.confirm('Delete the wallet saved in this browser? You need your recovery phrase to restore it.')) {
      webVault.wipe();
      window.location.reload();
    }
  };

  return (
    <Screen>
      <Title>ProofChain Wallet</Title>
      <Body>{isNew
        ? 'Set a password for this browser. It encrypts your wallet here; it cannot be recovered, but your recovery phrase can always restore the wallet.'
        : 'Enter your browser password to unlock.'}</Body>
      <Input value={pw} onChangeText={setPw} placeholder="Password" secureTextEntry autoFocus onSubmitEditing={isNew ? undefined : submit} />
      {isNew && <Input value={pw2} onChangeText={setPw2} placeholder="Repeat password" secureTextEntry onSubmitEditing={submit} />}
      {error && <Body color={colors.danger}>{error}</Body>}
      <Button label={busy ? 'Please wait...' : isNew ? 'Set password' : 'Unlock'} disabled={busy || !pw} onPress={submit} />
      {!isNew && <Button label="Forgot password: remove wallet from this browser" variant="ghost" onPress={forget} />}
    </Screen>
  );
}
