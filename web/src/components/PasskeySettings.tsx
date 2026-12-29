'use client';
import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { vault } from '../services/vault';
import { enablePasskeyUnlock, getPasskeyEnrollment, passkeyAvailability, removePasskeyEnrollment } from '../services/passkey';
import { Button, Card, Input } from './ui';

export function PasskeySettings() {
  const [enrolled, setEnrolled] = useState(false);
  const [supported, setSupported] = useState(true);
  const [supportReason, setSupportReason] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setEnrolled(!!getPasskeyEnrollment());
    const availability = passkeyAvailability();
    setSupported(availability.supported);
    setSupportReason(availability.reason);
  }, []);
  async function enable() {
    setBusy(true); setMsg(''); setError('');
    try {
      const phrases = await vault.phrasesForPasskey(password);
      await enablePasskeyUnlock(phrases);
      setEnrolled(true); setPassword('');
      setMsg('Passkey unlock is on for this device. Your password still works and is still needed for recovery and sensitive changes.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not enable passkey unlock.');
    } finally { setBusy(false); }
  }
  async function disable() {
    setBusy(true); setMsg(''); setError('');
    try {
      if (!(await vault.verify(password))) throw new Error('Wrong password. Passkey unlock was not changed.');
      removePasskeyEnrollment();
      setEnrolled(false); setPassword('');
      setMsg('Passkey unlock is off on this device. The passkey itself may still exist in your device passkey settings - delete it there too if you want it gone completely.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not turn off passkey unlock.');
    } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Fingerprint className="h-5 w-5" /> Fingerprint / passkey unlock</h2>
      <p className="text-sm text-muted">
        Optional extra unlock for this device only. It uses a WebAuthn passkey with a PRF secret released only after your
        fingerprint, face or device PIN. It never replaces your wallet password or recovery phrase, and nothing is sent to a server.
        If this browser or passkey cannot provide PRF, passkey unlock stays unavailable - it is never faked with a simple on/off flag.
      </p>
      {!supported && <p className="text-sm text-amber-300">Passkey unlock unavailable here: {supportReason}</p>}
      {supported && !enrolled && <p className="text-sm text-muted">{supportReason}</p>}
      <p className="text-sm">{enrolled ? 'Status: on for this device.' : 'Status: off.'}</p>
      <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Wallet password (required to change this)" autoComplete="current-password" />
      <div className="flex flex-wrap gap-2">
        {!enrolled && <Button disabled={busy || !supported || !password} onClick={() => void enable()}>{busy ? 'Waiting for device...' : 'Enable passkey unlock'}</Button>}
        {enrolled && <Button variant="ghost" disabled={busy || !password} onClick={() => void disable()}>Turn off / remove passkey unlock</Button>}
      </div>
      {msg && <p className="text-sm text-emerald-300">{msg}</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </Card>
  );
}
