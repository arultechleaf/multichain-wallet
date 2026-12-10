'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PasswordFields, passwordError } from '../../../components/PasswordFields';
import { Button, ErrorText } from '../../../components/ui';
import { useSession } from '../../../hooks/useSession';
import { vault } from '../../../services/vault';
import { walletService } from '../../../services/wallet.service';

export default function Import() {
  const [phrase, setPhrase] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const { add, busy, error } = useSession();
  const needsPassword = !vault.exists();
  const valid = walletService.isValidPhrase(phrase);
  const pErr = needsPassword ? passwordError(pw, pw2) : null;

  if (vault.exists() && !vault.isUnlocked()) {
    return <p className="text-sm">Unlock your wallet first, then import another one. <Link className="text-primary" href="/unlock">Unlock</Link></p>;
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !pErr) add(phrase, needsPassword ? pw : undefined); }}>
      <h1 className="text-xl font-bold">Import wallet</h1>
      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Recovery phrase</span>
        <textarea rows={3} autoComplete="off" spellCheck={false} value={phrase} onChange={(e) => setPhrase(e.target.value)}
          placeholder="12 or 24 words separated by spaces"
          className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-primary" />
        {phrase && !valid && <span className="text-xs text-danger">Not a valid recovery phrase yet</span>}
      </label>
      {needsPassword && <PasswordFields pw={pw} pw2={pw2} setPw={setPw} setPw2={setPw2} />}
      {needsPassword && pw2 && pErr && <p className="text-xs text-danger">{pErr}</p>}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" className="w-full" disabled={!valid || !!pErr} loading={busy}>Import</Button>
      <Link href="/welcome" className="block text-center text-sm text-muted">Back</Link>
    </form>
  );
}
