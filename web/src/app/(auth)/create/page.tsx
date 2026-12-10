'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { PasswordFields, passwordError } from '../../../components/PasswordFields';
import { Button, CopyButton, ErrorText } from '../../../components/ui';
import { useSession } from '../../../hooks/useSession';
import { vault } from '../../../services/vault';
import { walletService } from '../../../services/wallet.service';

export default function Create() {
  const phrase = useMemo(() => walletService.generatePhrase(), []);
  const words = phrase.split(' ');
  const [step, setStep] = useState<'show' | 'check' | 'password'>('show');
  const [saved, setSaved] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const { add, busy, error } = useSession();
  // Quick check: three random word positions.
  const asks = useMemo(() => [...Array(12).keys()].sort(() => Math.random() - 0.5).slice(0, 3).sort((a, b) => a - b), []);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const checked = asks.every((i) => answers[i]?.trim().toLowerCase() === words[i]);
  const needsPassword = !vault.exists();
  const unlockedAddMode = vault.exists() && vault.isUnlocked();

  if (vault.exists() && !vault.isUnlocked()) {
    return <p className="text-sm">Unlock your wallet first, then add another one from Settings. <Link className="text-primary" href="/unlock">Unlock</Link></p>;
  }

  if (step === 'show') {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold">Your recovery phrase</h1>
          <p className="mt-1 text-sm text-muted">Write these 12 words down in order and keep them offline. Anyone with them controls your funds.</p>
        </div>
        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-surface p-3">
          {words.map((w, i) => (
            <span key={i} className="rounded-lg bg-white px-2 py-1.5 text-sm"><span className="mr-1 text-muted">{i + 1}.</span>{w}</span>
          ))}
        </div>
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I wrote it down</label>
          <CopyButton secret text={phrase} />
        </div>
        <Button className="w-full" disabled={!saved} onClick={() => setStep('check')}>Continue</Button>
      </div>
    );
  }

  if (step === 'check') {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold">Confirm your phrase</h1>
        {asks.map((i) => (
          <label key={i} className="block text-sm">
            Word #{i + 1}
            <input className="mt-1 w-full rounded-xl border border-line px-3 py-2 outline-none focus:border-primary"
              value={answers[i] ?? ''} onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })} />
          </label>
        ))}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setStep('show')}>Back</Button>
          <Button className="flex-1" disabled={!checked} onClick={() => (needsPassword ? setStep('password') : add(phrase))} loading={busy}>Continue</Button>
        </div>
        {unlockedAddMode && <ErrorText>{error}</ErrorText>}
      </div>
    );
  }

  const pErr = passwordError(pw, pw2);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!pErr) add(phrase, pw); }}>
      <h1 className="text-xl font-bold">Set a password</h1>
      <PasswordFields pw={pw} pw2={pw2} setPw={setPw} setPw2={setPw2} />
      {pw2 && pErr && <p className="text-xs text-danger">{pErr}</p>}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" className="w-full" disabled={!!pErr} loading={busy}>Create wallet</Button>
    </form>
  );
}
