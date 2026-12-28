'use client';
import { useRef, useState } from 'react';
import { exportVaultBackup, importVaultBackup, vaultVersion } from '../services/vault';

export default function BackupPanel() {
  const [password, setPassword] = useState(''); const [exportPassword, setExportPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const download = async () => {
    try {
      const blob = new Blob([await exportVaultBackup(password)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `proofchain-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); URL.revokeObjectURL(a.href);
      setMsg('Encrypted backup downloaded. It still needs your wallet password to restore.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Export failed'); }
  };
  const restore = async (file: File) => {
    if (!password) { setMsg('Enter the backup password first.'); return; }
    if (!window.confirm('Restore this backup? It will replace the wallet vault on this device.')) return;
    setBusy(true);
    try { const n = await importVaultBackup(await file.text(), password); setMsg(`Backup restored (${n} wallet${n === 1 ? '' : 's'}). Reloading…`); setTimeout(() => window.location.reload(), 800); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Restore failed'); }
    finally { setBusy(false); }
  };
  return (
    <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
      <h2 className="font-semibold">Encrypted vault backup</h2>
      <p className="text-sm text-muted">Vault format v{vaultVersion() ?? '—'} (ML-KEM-768 hybrid). Export an encrypted backup file, or restore one on this device. The file is useless without your wallet password — still store it safely.</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={download} className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white">Export backup</button>
        <button disabled={busy} onClick={() => fileRef.current?.click()} className="rounded-xl border border-line px-4 py-2 text-sm font-medium disabled:opacity-50">Restore backup…</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ''; }} />
      </div>
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Backup password (for restore)" className="w-full rounded-xl border border-line bg-transparent px-3 py-2 text-sm" />
      {msg && <p className="text-sm text-muted">{msg}</p>}
    </section>
  );
}
