'use client';
import { useEffect, useState } from 'react';
import { TxRiskPanel } from '../../../components/TxRiskPanel';
import type { TxRisk } from '../../../security/txRisk';
import { vault } from '@/services/vault';
import { approveProposal, approveRequest, describeRequest, riskForWcRequest, simulateWcRequest, disconnectSession, initWalletConnect, pairWalletConnect, rejectProposal, rejectRequest, wcEnabled, type WcProposal, type WcRequest } from '../../../services/walletconnect';

export default function ConnectPage() {
  const [uri, setUri] = useState('');
  const [msg, setMsg] = useState(wcEnabled() ? '' : 'WalletConnect is not configured yet. Set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID in Vercel (from cloud.reown.com) and redeploy.');
  const [proposal, setProposal] = useState<WcProposal | null>(null);
  const [request, setRequest] = useState<WcRequest | null>(null);
  const [wcRisk, setWcRisk] = useState<TxRisk | null>(null);
  const [riskAck, setRiskAck] = useState(false);
  useEffect(() => {
    setRiskAck(false);
    if (!request) { setWcRisk(null); return; }
    setWcRisk(riskForWcRequest(request));
    let cancelled = false;
    simulateWcRequest(request).then((sim) => { if (!cancelled) setWcRisk(riskForWcRequest(request, sim)); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [request]);
  const [sessions, setSessions] = useState<{ topic: string; name: string; url: string }[]>([]);
  const [busy, setBusy] = useState(false); const [pw, setPw] = useState('');
  useEffect(() => { if (wcEnabled()) initWalletConnect({ onProposal: setProposal, onRequest: setRequest, onSessions: setSessions }).catch((e) => setMsg(e instanceof Error ? e.message : 'WalletConnect failed to start')); }, []);
  const run = async (fn: () => Promise<void>, ok: string) => { setBusy(true); try { await fn(); setMsg(ok); } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); } finally { setBusy(false); } };
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">WalletConnect</h1>
      <p className="text-sm text-muted">Connect to an EVM dApp: copy its WalletConnect pairing URI (wc:…) and paste it here. Every session, signature and transaction needs your approval on this page. Only approve requests you started.</p>
      <div className="flex gap-2">
        <input value={uri} onChange={(e) => setUri(e.target.value)} placeholder="wc:…" className="flex-1 rounded-xl border border-line bg-transparent px-3 py-2 text-sm" />
        <button disabled={busy || !wcEnabled()} onClick={() => run(async () => { await pairWalletConnect(uri); setUri(''); }, 'Pairing… approve the session below when it appears.')} className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Pair</button>
      </div>
      {msg && <p className="text-sm text-muted">{msg}</p>}
      {proposal && (
        <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
          <h2 className="font-semibold">Session request</h2>
          <p className="text-sm">{proposal.name} · {proposal.url}</p>
          <p className="text-sm text-muted">Chains: {proposal.chains.join(', ') || 'EVM'}</p>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => run(async () => { await approveProposal(proposal.id); setProposal(null); }, 'Session approved.')} className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Approve</button>
            <button disabled={busy} onClick={() => run(async () => { await rejectProposal(proposal.id); setProposal(null); }, 'Session rejected.')} className="rounded-xl border border-line px-4 py-2 text-sm disabled:opacity-50">Reject</button>
          </div>
        </section>
      )}
      {request && (<div className="space-y-2 rounded-xl border border-amber-500/40 p-3 text-sm"><p className="font-semibold">Review carefully - dApp identity is self-declared and unverified.</p>{describeRequest(request).map((l: string,i: number)=><p key={i} className={l.startsWith('WARNING')?'text-red-500 font-semibold':'break-all'}>{l}</p>)}<input type="password" value={pw} onChange={e=>setPw(e.target.value)} placeholder="Wallet password to approve" className="w-full rounded-lg border border-line bg-transparent px-3 py-2" /></div>)} {request && (
        <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
          <h2 className="font-semibold">Request: {request.method}</h2>
          <p className="text-sm text-muted">Chain {request.chainId}. Review carefully — approving a transaction spends real funds.</p>
          <pre className="max-h-48 overflow-auto rounded-xl bg-black/20 p-3 text-xs">{JSON.stringify(request.params, null, 2)}</pre>
          <div className="flex gap-2">
            {wcRisk && <TxRiskPanel risk={wcRisk} acknowledged={riskAck} onAcknowledged={setRiskAck} />}
          <button disabled={busy} onClick={() => run(async () => { if (wcRisk?.level === 'red' && !riskAck) throw new Error('Tick the high-risk acknowledgement first.'); if (!(await vault.verify(pw))) throw new Error('Wrong wallet password - request not approved.'); await approveRequest(request); setPw(''); setRequest(null); }, 'Request approved.')} className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Approve</button>
            <button disabled={busy} onClick={() => run(async () => { await rejectRequest(request); setRequest(null); }, 'Request rejected.')} className="rounded-xl border border-line px-4 py-2 text-sm disabled:opacity-50">Reject</button>
          </div>
        </section>
      )}
      {sessions.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-5 space-y-2">
          <h2 className="font-semibold">Active sessions</h2>
          {sessions.map((s) => (<div key={s.topic} className="flex items-center justify-between gap-2 text-sm"><span>{s.name} · {s.url}</span><button disabled={busy} onClick={() => run(() => disconnectSession(s.topic), 'Disconnected.')} className="rounded-lg border border-line px-3 py-1 disabled:opacity-50">Disconnect</button></div>))}
        </section>
      )}
    </main>
  );
}
