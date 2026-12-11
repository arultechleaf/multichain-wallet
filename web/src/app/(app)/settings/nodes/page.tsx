'use client';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { caip2 } from '../../../../chains/caip';
import { hostOf } from '../../../../chains/http';
import type { NodeStatus } from '../../../../chains/nodes';
import { Button, Card, ErrorText, Input, Spinner, cx } from '../../../../components/ui';
import { CHAINS, getChain } from '../../../../constants/chains';
import { useNodeStatus } from '../../../../hooks/useNodeStatus';
import { useAppStore } from '../../../../store';
import { NODE_TRUST_TEXT, useNodes } from '../../../../store/nodes';

const STATE: Record<NodeStatus['state'], { text: string; tone: string }> = {
  ok: { text: 'In sync', tone: 'text-success' },
  behind: { text: 'Behind', tone: 'text-warning' },
  'wrong-chain': { text: 'Wrong network', tone: 'text-danger' },
  down: { text: 'Not reachable', tone: 'text-danger' },
};

export default function NodesPage() {
  const [chainId, setChainId] = useState(useAppStore.getState().chainId);
  const chain = getChain(chainId);
  const { custom, add, remove } = useNodes();
  const { nodes, refresh } = useNodeStatus(chainId);
  const [url, setUrl] = useState('');
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Trust is given once per URL: changing the URL or network asks again.
  useEffect(() => { setTrust(false); setError(null); }, [url, chainId]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); await refresh(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-primary"><ArrowLeft className="h-4 w-4" /> Settings</Link>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Network nodes</h1>
        <button onClick={() => void refresh()} title="Check again" className="rounded-lg p-2 text-primary hover:bg-tint"><RefreshCw className="h-4 w-4" /></button>
      </div>

      <Card className="space-y-3">
        <select value={chainId} onChange={(e) => setChainId(e.target.value)} aria-label="Network" className="w-full rounded-xl border border-line px-3 py-2.5 text-sm">
          {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <p className="font-mono text-xs text-muted">{caip2(chain)}</p>
        {!nodes ? <Spinner /> : nodes.map((n) => (
          <div key={n.url} className="rounded-xl border border-line p-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate font-semibold">{hostOf(n.url)}{n.custom && <span className="ml-2 rounded-full bg-tint px-2 py-0.5 text-xs text-primary">Yours</span>}</span>
              <span className={cx('shrink-0 text-xs font-semibold', STATE[n.state].tone)}>{STATE[n.state].text}</span>
            </div>
            <p className="num mt-1 text-xs break-words text-muted">
              {n.height !== undefined ? `${n.latencyMs} ms · block ${n.height.toLocaleString()}${n.behind ? ` · ${n.behind} behind` : ''}` : n.error}
            </p>
          </div>
        ))}
        <p className="text-xs text-muted">If a node fails, the wallet moves to the next one by itself.</p>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-bold">Your own {chain.name} node</h2>
        {custom[chainId] ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="truncate">{hostOf(custom[chainId])} is used first; public nodes are the backup.</span>
            <Button variant="danger" loading={busy} onClick={() => run(() => remove(chainId))}>Remove</Button>
          </div>
        ) : (
          <>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} placeholder="https://node.example.com"
              hint={chain.family === 'bitcoin' ? 'Esplora or mempool.space API address' : chain.family === 'tron' ? 'Tron full node HTTP API address' : 'JSON-RPC address'} />
            <label className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-warning">
              <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
              <span>{NODE_TRUST_TEXT} <b>I trust this node.</b></span>
            </label>
            <Button loading={busy} disabled={!url.trim() || !trust} onClick={() => run(async () => { await add(chainId, url); setUrl(''); })}>Check and use</Button>
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </Card>
    </div>
  );
}
