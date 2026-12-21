'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, ErrorText, Input } from '../../../components/ui';
import { resumeSession, useSession } from '../../../hooks/useSession';
import { vault } from '../../../services/vault';

export default function Unlock() {
  const router = useRouter();
  const [pw, setPw] = useState('');
  const { unlock, busy, error } = useSession();
  const [forget, setForget] = useState(false);

  useEffect(() => {
    if (!vault.exists()) { router.replace('/welcome'); return; }
    // A refreshed tab that was active in the last 5 minutes goes straight back in.
    resumeSession().then((ok) => { if (ok) router.replace('/dashboard'); });
  }, [router]);

  // Live countdown while locked out after too many wrong passwords.
  const [wait, setWait] = useState(() => vault.lockoutLeft());
  useEffect(() => {
    const t = setInterval(() => setWait(vault.lockoutLeft()), 1000);
    return () => clearInterval(t);
  }, [error]);

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); unlock(pw); }}>
      <div>
        <h1 className="text-xl font-bold">Welcome back</h1>
        <p className="mt-1 text-sm text-muted">Enter your password to unlock.</p>
      </div>
      <Input type="password" autoFocus autoComplete="current-password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <ErrorText>{error}</ErrorText>
      <Button type="submit" className="w-full" loading={busy} disabled={!pw || wait > 0}>{wait > 0 ? `Try again in ${wait} s` : 'Unlock'}</Button>
      {!forget ? (
        <button type="button" onClick={() => setForget(true)} className="block w-full text-center text-xs text-muted hover:text-primary">Forgot password?</button>
      ) : (
        <div className="rounded-xl bg-red-50 p-3 text-xs text-danger">
          The password cannot be recovered. You can remove the wallets from this browser and import them again with your recovery phrase.
          <Button type="button" variant="danger" className="mt-2 w-full" onClick={() => { localStorage.removeItem('pc.vault'); router.replace('/welcome'); }}>
            Remove wallets from this browser
          </Button>
        </div>
      )}
    </form>
  );
}
