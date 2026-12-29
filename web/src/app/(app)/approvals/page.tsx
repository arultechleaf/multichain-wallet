'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button, Card, Input } from '@/components/ui';
import { activeEvmAccount, revokeApproval, scanApprovals, type ApprovalItem, type ChainScan } from '@/services/approvals';


export default function ApprovalsPage() {
  const [account, setAccount] = useState<string | null>(null);
  const [scans, setScans] = useState<ChainScan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ApprovalItem | null>(null);
  const [password, setPassword] = useState('');
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState('');
  const [done, setDone] = useState<{ item: ApprovalItem; hash: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const acct = await activeEvmAccount();
      setAccount(acct);
      if (!acct) { setScans([]); setError('Wallet is locked. Unlock your wallet, then open this page again.'); return; }
      setScans(await scanApprovals(acct));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not scan approvals.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const all = useMemo(() => scans.flatMap((s) => s.approvals), [scans]);
  const unlimitedCount = all.filter((a) => a.unlimited).length;
  const failed = scans.filter((s) => s.status === 'error');

  async function confirmRevoke() {
    if (!selected || revoking) return;
    setRevoking(true); setRevokeError('');
    try {
      const hash = await revokeApproval(selected, password);
      setDone({ item: selected, hash });
      setScans((prev) => prev.map((s) => ({ ...s, approvals: s.approvals.filter((a) => a.id !== selected.id) })));
      setSelected(null); setPassword('');
    } catch (e) {
      setRevokeError(e instanceof Error ? e.message : 'Revoke failed. Nothing may have been sent — check the explorer before retrying.');
    } finally { setRevoking(false); }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><ShieldAlert className="h-6 w-6 text-red-400" /> Token approvals</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Apps you approved can move your tokens without asking again. Review each spender below and revoke anything you do not recognise. Revoking sets the allowance to 0 (NFT: approval for all off).</p>
          {account && <p className="mt-2 break-all text-xs text-muted">Account: <span className="font-mono text-white/80">{account}</span></p>}
        </div>
        <Button variant="ghost" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Rescan
        </Button>
      </div>

      {done && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div>Revoke sent for <b>{done.item.tokenSymbol}</b> on {done.item.chainName}. It takes effect once the transaction confirms.
            {done.item.txUrl && <> <a className="inline-flex items-center gap-1 underline" target="_blank" rel="noreferrer" href={`${done.item.txUrl}${done.hash}`}>View transaction <ExternalLink className="h-3 w-3" /></a></>}
          </div>
        </div>
      )}
      {error && <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">{error}</div>}

      {loading ? (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted"><Loader2 className="h-5 w-5 animate-spin" /> Scanning supported EVM networks for approvals… this can take a few seconds.</Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4"><p className="text-2xl font-bold">{all.length}</p><p className="text-xs text-muted">Active approvals found</p></Card>
            <Card className="p-4"><p className="text-2xl font-bold text-red-400">{unlimitedCount}</p><p className="text-xs text-muted">Unlimited / all-NFT approvals</p></Card>
            <Card className="p-4"><p className="text-2xl font-bold">{scans.filter((s) => s.status === 'ok').length}/{scans.length}</p><p className="text-xs text-muted">Networks scanned</p></Card>
          </div>

          {all.length === 0 && !error && (
            <Card className="p-8 text-center">
              <ShieldCheck className="mx-auto h-10 w-10 text-emerald-400" />
              <h2 className="mt-3 font-semibold">No active approvals found</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">No spender currently has permission to move tokens from this account on the networks we could scan. Older approvals may be outside some RPC log limits — see network notes below.</p>
            </Card>
          )}

          {scans.map((scan) => (
            <section key={scan.chainKey} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{scan.chainName}{scan.testnet ? ' (testnet)' : ''}</h2>
                <span className="text-xs text-muted">Chain {scan.chainId}</span>
                {scan.status === 'ok' && scan.scannedNote && <span className="text-xs text-muted">· {scan.scannedNote}</span>}
              </div>
              {scan.status === 'error' ? (
                <div className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Could not scan {scan.chainName} (RPC error: {scan.error}). Approvals on this network, if any, are not shown. Try Rescan later.
                </div>
              ) : scan.approvals.length === 0 ? (
                <p className="text-sm text-muted">No active approvals on this network.</p>
              ) : scan.approvals.map((a) => (
                <Card key={a.id} className={`p-4 ${a.unlimited ? 'border-red-500/50' : ''}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold">{a.tokenSymbol} <span className="text-sm font-normal text-muted">{a.tokenName} · {a.kind === 'nft' ? 'NFT approval for all' : 'ERC-20 allowance'}</span></p>
                      <p className={a.unlimited ? 'font-bold text-red-400' : 'font-medium'}>
                        {a.kind === 'nft' ? a.allowanceLabel : `${a.allowanceLabel}${a.unlimited ? '' : ` ${a.tokenSymbol}`}`}
                        {a.unlimited && a.kind === 'erc20' ? ' — this spender can move any amount' : ''}
                      </p>
                      <p className="break-all text-xs text-muted">Spender: <span className="font-mono">{a.spender}</span></p>
                      <p className="break-all text-xs text-muted">Token contract: <span className="font-mono">{a.token}</span></p>
                      {a.addressUrl && <a className="inline-flex items-center gap-1 text-xs underline" target="_blank" rel="noreferrer" href={`${a.addressUrl}${a.spender}`}>Check spender on explorer <ExternalLink className="h-3 w-3" /></a>}
                    </div>
                    <Button variant="danger" onClick={() => { setSelected(a); setPassword(''); setRevokeError(''); }}>Revoke</Button>
                  </div>
                </Card>
              ))}
            </section>
          ))}
          {failed.length > 0 && <p className="text-xs text-muted">{failed.length} network(s) could not be scanned due to RPC limits or downtime; other networks are unaffected.</p>}
          <p className="text-xs text-muted">How this works: we read Approval events for your account from each network&apos;s public RPC, then re-check the current allowance on-chain before showing it. Some RPCs only return recent logs, so very old approvals may not appear.</p>
        </>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg space-y-4 rounded-3xl border border-line bg-surface p-5 shadow-2xl">
            <h2 className="text-lg font-bold">Revoke this approval?</h2>
            <div className="space-y-2 text-sm">
              <p>{selected.kind === 'nft'
                ? <>This stops <b className="break-all font-mono text-xs">{selected.spender}</b> from moving <b>all your {selected.tokenSymbol} NFTs</b> on <b>{selected.chainName}</b>.</>
                : <>This sets the <b>{selected.tokenSymbol}</b> allowance for spender <b className="break-all font-mono text-xs">{selected.spender}</b> on <b>{selected.chainName}</b> to <b>0</b>. Current allowance: <span className={selected.unlimited ? 'font-bold text-red-400' : ''}>{selected.allowanceLabel}</span>.</>}</p>
              <p className="break-all text-xs text-muted">Token contract: <span className="font-mono">{selected.token}</span> · Chain ID {selected.chainId}</p>
              <p className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                This sends an on-chain transaction on {selected.chainName} and costs gas in {selected.nativeSymbol}. Make sure you have a small {selected.nativeSymbol} balance there. It cannot be undone — the app would need a new approval later.
              </p>
            </div>
            <label className="block text-sm">Wallet password (required to sign)
              <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your wallet password" className="mt-1" />
            </label>
            {revokeError && <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{revokeError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setSelected(null)} disabled={revoking}>Cancel</Button>
              <Button variant="danger" onClick={() => void confirmRevoke()} disabled={revoking || !password}>
                {revoking ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending revoke…</> : 'Revoke approval'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
