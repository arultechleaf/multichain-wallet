'use client';
import { ArrowRight, Send, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CHAINS, getChain } from '../constants/chains';
import { useBalance } from '../hooks/useBalance';
import { useHistory } from '../hooks/useHistory';
import { useLiveTokens } from '../hooks/useLiveTokens';
import { usePrice } from '../hooks/usePrice';
import { api } from '../services/api';
import { useAppStore, useChainAddress } from '../store';
import { Modal, Spinner, cx } from './ui';

/** A button the assistant adds: opens a page prefilled; the user still reviews and confirms. */
type AiAction =
  | { type: 'swap'; label: string; params: { fromChain: string; fromToken: string; toChain: string; toToken: string; amount?: string } }
  | { type: 'send'; label: string; params: { chain: string; to: string; amount?: string } }
  | { type: 'token'; label: string; params: { id: string } };

type QuoteCard = {
  type: 'quote'; fromChain: string; toChain: string; fromToken: string; toToken: string;
  amount: string; toAmount: string; toAmountMin: string; route: string; durationSec?: number; gasUsd?: number;
};

type Msg = { role: 'user' | 'assistant'; content: string; actions?: AiAction[]; cards?: QuoteCard[] };

const SUGGESTIONS = [
  "What's my portfolio worth?",
  'How much USDT for 0.1 ETH?',
  "What's trending in the market?",
  'Swap SOL to BTC',
  'Summarise my recent transactions',
];

const chainName = (id: string) => CHAINS.find((c) => c.id === id)?.name ?? id;
const num = (v: string) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 6 });

/** Looks like a recovery phrase or a private key: never sent anywhere. */
const looksSecret = (t: string) =>
  /\b(0x)?[0-9a-fA-F]{64}\b/.test(t) || /^\s*([a-z]{3,8}\s+){11,23}[a-z]{3,8}\s*$/.test(t.trim().toLowerCase());

const FAB = 56; // button size, px
const FAB_KEY = 'pc.aiFabPos';
const clampPos = (p: { x: number; y: number }) => ({
  x: Math.min(Math.max(p.x, 8), window.innerWidth - FAB - 8),
  // Keep clear of the header (logo, network, menu) at the top.
  y: Math.min(Math.max(p.y, 140), window.innerHeight - FAB - 16),
});
/** Saved as a share of the screen, so the button keeps its place when the window or phone resizes. */
const toFrac = (p: { x: number; y: number }) => ({ fx: p.x / window.innerWidth, fy: p.y / window.innerHeight });
const fromFrac = (f: { fx: number; fy: number }) => ({ x: f.fx * window.innerWidth, y: f.fy * window.innerHeight });
const bottomRight = () => ({ x: window.innerWidth - FAB - 16, y: window.innerHeight - FAB - 24 });

/** Floating AI button: drag it anywhere (position is remembered), tap to open the chat. */
export function AiFab() {
  const token = useAppStore((s) => s.token);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);

  // Saved position, or bottom-right; kept on screen when the window resizes.
  useEffect(() => {
    // Saved spot as screen fractions; older pixel positions or none -> bottom-right.
    const saved = () => {
      try {
        const s = JSON.parse(localStorage.getItem(FAB_KEY) ?? 'null');
        if (s && typeof s.fx === 'number' && typeof s.fy === 'number') return fromFrac(s);
      } catch {}
      return bottomRight();
    };
    setPos(clampPos(saved()));
    const onResize = () => setPos(clampPos(saved()));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const down = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pos) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false };
  };
  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    setDragging(true);
    setPos(clampPos({ x: e.clientX - d.dx, y: e.clientY - d.dy }));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d) return;
    if (!d.moved) return setOpen(true); // a tap, not a drag
    setPos((p) => { if (p) try { localStorage.setItem(FAB_KEY, JSON.stringify(toFrac(p))); } catch {} return p; });
  };

  if (!token || !pos) return null;
  return (
    <>
      <button
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setOpen(true); }}
        title="Ask AI · drag to move" aria-label="Ask AI"
        style={{ left: pos.x, top: pos.y, width: FAB, height: FAB, touchAction: 'none' }}
        className={cx(
          'fixed z-40 flex items-center justify-center rounded-full bg-gradient-to-br from-[#8b6dff] via-primary to-[#4f2fd6] text-white ring-4 ring-white/70 select-none',
          dragging ? 'scale-110 cursor-grabbing shadow-[0_14px_32px_rgba(109,74,255,0.55)]' : 'cursor-grab shadow-[0_8px_24px_rgba(109,74,255,0.45)] transition-transform hover:scale-105',
        )}>
        {!dragging && <span className="pointer-events-none absolute inset-0 -z-10 animate-ping rounded-full bg-primary/30 [animation-duration:2.5s]" />}
        <Sparkles className="pointer-events-none h-6 w-6" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="AI assistant" wide>
        <div className="h-[65vh]"><AiChat onAction={() => setOpen(false)} /></div>
      </Modal>
    </>
  );
}

export function AiChat({ onAction }: { onAction?: () => void }) {
  const router = useRouter();
  const { chainId, token, addresses, setChain } = useAppStore();
  const chain = getChain(chainId);
  const address = useChainAddress();
  const { balance } = useBalance();
  const { price } = usePrice(chain.coingeckoId);
  const txs = useHistory();
  const live = useLiveTokens(chain, address);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, busy]);

  const runAction = (a: AiAction) => {
    onAction?.();
    if (a.type === 'token') return router.push(`/token/${encodeURIComponent(a.params.id)}`);
    if (a.type === 'send') {
      if (a.params.chain !== chainId) setChain(a.params.chain);
      const q = new URLSearchParams({ to: a.params.to, ...(a.params.amount ? { amount: a.params.amount } : {}) });
      return router.push(`/send?${q}`);
    }
    if (a.params.fromChain !== chainId) setChain(a.params.fromChain);
    const q = new URLSearchParams({ toChain: a.params.toChain, to: a.params.toToken, fromToken: a.params.fromToken, ...(a.params.amount ? { amount: a.params.amount } : {}) });
    router.push(`/swap?${q}`);
  };

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setError(null);
    if (looksSecret(q)) {
      setInput('');
      setError('That looks like a recovery phrase or private key, so it was not sent. Never share it with anyone, including AI.');
      return;
    }
    const next: Msg[] = [...messages, { role: 'user', content: q }];
    setMessages(next);
    setInput('');
    setBusy(true);
    try {
      const tokens = live.held.map((h) => ({ symbol: h.token.symbol, balance: h.balance, usd: h.usd ?? null }));
      const coinUsd = balance != null && price != null ? Number(balance) * price : null;
      const wallet = {
        network: chain.name, chainId: chain.id, symbol: chain.symbol, testnet: !!chain.testnet,
        address, addresses, balance, usdPrice: price, tokens,
        portfolioUsd: coinUsd != null ? coinUsd + tokens.reduce((s, t) => s + (t.usd ?? 0), 0) : null,
        recent: txs.items.slice(0, 10).map((t) => ({ direction: t.direction, amount: t.amount, counterparty: t.counterparty, status: t.status, timestamp: t.timestamp })),
      };
      const history = next.map((m) => ({ role: m.role, content: m.content }));
      const res = await api<{ reply: string; actions?: AiAction[]; cards?: QuoteCard[] }>('/ai/chat', { body: { messages: history, wallet } });
      setMessages([...next, { role: 'assistant', content: res.reply || '(no answer)', actions: res.actions, cards: res.cards }]);
    } catch (e: any) {
      setError(e?.status === 401 ? 'Sign-in to the backend expired. Lock and unlock the wallet, then try again.' : e?.message ?? 'AI request failed');
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return <p className="text-sm text-muted">The assistant needs the backend. Start it and unlock the wallet again.</p>;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {!messages.length && (
          <div className="space-y-3">
            <div className="flex items-start gap-3 rounded-2xl bg-surface p-4 text-sm text-muted">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              Sees your public addresses, {chain.name} balance, tokens and recent transactions, never your recovery phrase or keys. It can fetch live prices and swap quotes and prepare a swap or send, but you always review and confirm it yourself.
            </div>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-full border border-line px-3 py-1.5 text-xs font-medium hover:border-primary hover:text-primary">{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : ''}>
            <div className={m.role === 'user' ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm text-white' : 'max-w-[92%] space-y-2'}>
              {m.role === 'user' ? m.content : <p className="whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-surface px-4 py-2.5 text-sm">{m.content}</p>}
              {m.cards?.map((c, j) => (
                <div key={j} className="rounded-2xl border border-line p-3 text-sm">
                  <div className="text-xs text-muted">{chainName(c.fromChain)} → {chainName(c.toChain)} · via {c.route}</div>
                  <div className="mt-1 font-semibold">{num(c.amount)} {c.fromToken} → {num(c.toAmount)} {c.toToken}</div>
                  <div className="mt-0.5 text-xs text-muted">
                    Min {num(c.toAmountMin)} {c.toToken}
                    {c.gasUsd != null && ` · gas ~$${c.gasUsd.toFixed(2)}`}
                    {c.durationSec != null && ` · ~${Math.max(1, Math.round(c.durationSec / 60))} min`}
                  </div>
                </div>
              ))}
              {!!m.actions?.length && (
                <div className="flex flex-wrap gap-2">
                  {m.actions.map((a, j) => (
                    <button key={j} onClick={() => runAction(a)} className="inline-flex items-center gap-1 rounded-xl bg-tint px-3 py-1.5 text-xs font-semibold text-primary hover:bg-[#e2dbff]">
                      {a.label} <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-sm text-muted"><Spinner className="h-4 w-4" /> Thinking…</div>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(input); }} className="mt-3 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about prices, swaps, your wallet…"
          className="flex-1 rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-primary" />
        <button type="submit" disabled={busy || !input.trim()} className="rounded-xl bg-primary px-3.5 text-white disabled:opacity-50"><Send className="h-4 w-4" /></button>
      </form>
    </div>
  );
}
