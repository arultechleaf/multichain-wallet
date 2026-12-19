'use client';
import { BadgeCheck, Search } from 'lucide-react';
import { useState } from 'react';
import { confirmWithPassword } from '../../../components/PasswordPrompt';
import { Button, Card, CopyButton, ErrorText, Input, Spinner } from '../../../components/ui';
import { PROOF_REGISTRY } from '../../../constants/config';
import { useRemote } from '../../../hooks/useRemote';
import { chainService } from '../../../services/chain.service';
import { proofsService } from '../../../services/proofs.service';
import { useAppStore } from '../../../store';

/** Proof of existence: keccak256 of text or a file, saved to the backend and optionally anchored on-chain. */
export default function Proofs() {
  const token = useAppStore((s) => s.token);
  const list = useRemote(() => (token ? proofsService.list() : Promise.resolve([])), [token]);
  const [text, setText] = useState('');
  const [hash, setHash] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [anchor, setAnchor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [check, setCheck] = useState('');
  const [verified, setVerified] = useState<string | null>(null);

  const hashFile = async (f: File) => {
    const { keccak256 } = await import('ethers');
    setHash(keccak256(new Uint8Array(await f.arrayBuffer())));
    setText('');
    if (!label) setLabel(f.name);
  };

  const save = async () => {
    const h = hash ?? (text ? proofsService.hashText(text) : null);
    if (!h) return;
    setErr(null);
    setBusy(true);
    try {
      let txHash: string | undefined;
      if (anchor) {
        if (!(await confirmWithPassword(`Anchor ${h.slice(0, 18)}… on ${PROOF_REGISTRY.chainId} (pays gas)`))) return;
        txHash = await chainService.anchorProof(h);
      }
      await proofsService.create({ hash: h, label: label || undefined, txHash });
      setText(''); setHash(null); setLabel('');
      list.reload();
    } catch (e: any) {
      setErr(e.shortMessage ?? e.message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setVerified(null);
    try {
      const r = await proofsService.verify(check.trim());
      setVerified(r.exists ? `On-chain since ${new Date(r.timestamp * 1000).toLocaleString()} by ${r.submitter}` : 'Not found on-chain');
    } catch (e: any) {
      setVerified(e.message);
    }
  };

  if (!token) return <Card><p className="text-sm text-muted">Proofs need the backend. Start it, then lock and unlock the wallet.</p></Card>;

  const current = hash ?? (text ? proofsService.hashText(text) : null);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Proofs</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="font-bold">New proof</h2>
          <textarea rows={4} value={text} onChange={(e) => { setText(e.target.value); setHash(null); }} placeholder="Text to prove (it stays in your browser; only the hash is saved)"
            className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-primary" />
          <label className="block text-sm text-muted">or a file: <input type="file" className="text-sm" onChange={(e) => e.target.files?.[0] && hashFile(e.target.files[0])} /></label>
          {current && <p className="break-all rounded-lg bg-surface p-2 font-mono text-xs">{current}</p>}
          <Input placeholder="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
          {PROOF_REGISTRY.address && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={anchor} onChange={(e) => setAnchor(e.target.checked)} /> Also anchor on {PROOF_REGISTRY.chainId}</label>
          )}
          <ErrorText>{err}</ErrorText>
          <Button className="w-full" disabled={!current} loading={busy} onClick={save}>Save proof</Button>
        </Card>
        <Card className="space-y-3">
          <h2 className="font-bold">Verify on-chain</h2>
          <div className="flex gap-2">
            <Input placeholder="0x… hash" value={check} onChange={(e) => setCheck(e.target.value)} />
            <Button variant="secondary" onClick={verify} disabled={!/^0x[0-9a-fA-F]{64}$/.test(check.trim())}><Search className="h-4 w-4" /></Button>
          </div>
          {verified && <p className="text-sm">{verified}</p>}
        </Card>
      </div>
      <Card className="p-0!">
        <h2 className="px-5 pt-4 font-bold">Your proofs</h2>
        {list.loading ? <div className="p-6"><Spinner /></div> : !list.data?.length ? <p className="p-5 text-sm text-muted">No proofs yet.</p> : (
          <div className="divide-y divide-line">
            {list.data.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-5 py-3">
                <BadgeCheck className={p.txHash ? 'h-5 w-5 text-success' : 'h-5 w-5 text-muted'} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{p.label || 'Untitled'}</div>
                  <div className="truncate font-mono text-xs text-muted">{p.hash}</div>
                </div>
                <span className="hidden text-xs text-muted sm:block">{new Date(p.createdAt).toLocaleDateString()}</span>
                <CopyButton text={p.hash} />
              </div>
            ))}
          </div>
        )}
        {list.error && <p className="px-5 pb-4 text-sm text-danger">{list.error}</p>}
      </Card>
    </div>
  );
}
