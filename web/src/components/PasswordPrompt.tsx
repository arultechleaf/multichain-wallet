'use client';
import { useState } from 'react';
import { create } from 'zustand';
import { vault } from '../services/vault';
import { Button, ErrorText, Input, Modal } from './ui';

/** Replaces the phone's fingerprint prompt: every send / swap / secret reveal asks for the password again. */
interface Prompt {
  message: string | null;
  resolve: ((ok: boolean) => void) | null;
  ask: (message: string) => Promise<boolean>;
  close: (ok: boolean) => void;
}

const usePrompt = create<Prompt>((set, get) => ({
  message: null,
  resolve: null,
  ask: (message) => new Promise<boolean>((resolve) => set({ message, resolve })),
  close: (ok) => {
    get().resolve?.(ok);
    set({ message: null, resolve: null });
  },
}));

export const confirmWithPassword = (message: string) => usePrompt.getState().ask(message);

export function PasswordPrompt() {
  const { message, close } = usePrompt();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const done = (ok: boolean) => {
    setPw('');
    setErr(null);
    close(ok);
  };
  const submit = async () => {
    setBusy(true);
    const ok = await vault.verify(pw);
    setBusy(false);
    if (ok) done(true);
    else setErr('Wrong password');
  };

  return (
    <Modal open={!!message} onClose={() => done(false)} title="Confirm with password">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4">
        <p className="text-sm text-muted">{message}</p>
        <Input type="password" autoFocus placeholder="Wallet password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <ErrorText>{err}</ErrorText>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={() => done(false)}>Cancel</Button>
          <Button type="submit" className="flex-1" loading={busy} disabled={!pw}>Confirm</Button>
        </div>
      </form>
    </Modal>
  );
}
