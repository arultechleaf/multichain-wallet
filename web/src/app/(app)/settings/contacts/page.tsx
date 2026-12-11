'use client';
import { ArrowLeft, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { chainFromCaip2 } from '../../../../chains/caip';
import { Button, Card, CopyButton, ErrorText, Input } from '../../../../components/ui';
import { CHAINS } from '../../../../constants/chains';
import { useAppStore } from '../../../../store';
import { useContacts } from '../../../../store/contacts';

export default function ContactsPage() {
  const { items, save, remove } = useContacts();
  const [chainId, setChainId] = useState(useAppStore.getState().chainId);
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setError(null);
    try { await save(chainId, address, label); setLabel(''); setAddress(''); } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-primary"><ArrowLeft className="h-4 w-4" /> Settings</Link>
      <h1 className="text-2xl font-bold">Address book</h1>
      <Card className="space-y-3">
        <select value={chainId} onChange={(e) => setChainId(e.target.value)} aria-label="Network" className="w-full rounded-xl border border-line px-3 py-2.5 text-sm">
          {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Name" />
        <Input value={address} onChange={(e) => setAddress(e.target.value)} spellCheck={false} placeholder="Address" className="font-mono" />
        <ErrorText>{error}</ErrorText>
        <Button onClick={add} disabled={!label.trim() || !address.trim()}>Save</Button>
      </Card>
      <Card className="space-y-3">
        {!items.length && <p className="text-sm text-muted">No saved addresses yet.</p>}
        {items.map((c) => (
          <div key={c.chain + c.address} className="flex items-center gap-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{c.label} <span className="font-normal text-muted">· {chainFromCaip2(c.chain)?.name ?? c.chain}</span></p>
              <p className="font-mono text-xs break-all text-muted">{c.address}</p>
            </div>
            <CopyButton text={c.address} />
            <button onClick={() => void remove(c)} title={`Remove ${c.label}`} className="rounded-lg p-1.5 text-danger hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </Card>
    </div>
  );
}
