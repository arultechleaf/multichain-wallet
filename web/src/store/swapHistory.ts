import { create } from 'zustand';
import { SwapState, getSwapStatus } from '../chains/swap';
import { formatUnits } from 'ethers';
import { CHAINS, getChain } from '../constants/chains';

/** One swap made from this browser (public data only). */
export interface SwapRecord {
  hash: string;
  owner: string; // EVM address of the wallet that made it
  fromChain: string;
  toChain: string;
  fromSymbol: string;
  toSymbol: string;
  fromLogo?: string;
  toLogo?: string;
  amount: string;
  toAmount: string;
  tool: string;
  createdAt: number;
  state: SwapState;
  receivingHash?: string;
  message?: string;
}

const KEY = 'pc.swaps';
const MAX = 300;

const read = (): SwapRecord[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
};
const write = (l: SwapRecord[]) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, MAX))); } catch {} };

/** LI.FI chain id -> our chain id (mainnets). */
const LIFI_IDS: Record<number, string> = { 1151111081099710: 'solana', 20000000000001: 'bitcoin', 728126428: 'tron' };
const chainFromLifi = (id: number) => LIFI_IDS[id] ?? CHAINS.find((c) => !c.testnet && c.chainId === id)?.id;

interface LifiSide { txHash?: string; chainId?: number; amount?: string; timestamp?: number; token?: { symbol?: string; decimals?: number; logoURI?: string } }
interface LifiTransfer { status?: string; substatus?: string; substatusMessage?: string; tool?: string; sending?: LifiSide; receiving?: LifiSide }

const units = (amount?: string, decimals?: number) => {
  if (!amount || decimals == null) return '0';
  try { return formatUnits(BigInt(amount), decimals); } catch { return '0'; }
};

/** Swaps LI.FI has recorded for these addresses (also the ones made in the mobile app). */
async function fetchLifi(addresses: string[], owner: string): Promise<SwapRecord[]> {
  const out: SwapRecord[] = [];
  await Promise.all([...new Set(addresses)].map(async (a) => {
    try {
      const res = await fetch(`https://li.quest/v1/analytics/transfers?wallet=${encodeURIComponent(a)}`);
      if (!res.ok) return;
      const { transfers = [] }: { transfers?: LifiTransfer[] } = await res.json();
      for (const t of transfers) {
        const s = t.sending;
        const r = t.receiving;
        const fromChain = s?.chainId != null ? chainFromLifi(s.chainId) : undefined;
        if (!s?.txHash || !fromChain) continue;
        const toChain = (r?.chainId != null && chainFromLifi(r.chainId)) || fromChain;
        out.push({
          hash: s.txHash, owner, fromChain, toChain,
          fromSymbol: s.token?.symbol ?? '?', toSymbol: r?.token?.symbol ?? '?',
          fromLogo: s.token?.logoURI, toLogo: r?.token?.logoURI,
          amount: units(s.amount, s.token?.decimals), toAmount: units(r?.amount, r?.token?.decimals),
          tool: t.tool ?? 'lifi',
          createdAt: (s.timestamp ?? 0) * 1000 || Date.now(),
          state: t.status === 'DONE' ? (t.substatus === 'REFUNDED' ? 'refunded' : 'done') : t.status === 'FAILED' ? 'failed' : 'pending',
          receivingHash: r?.txHash, message: t.substatusMessage,
        });
      }
    } catch { /* offline: keep local list */ }
  }));
  return out;
}

/** Sepolia swaps (Uniswap V3 router) and ETH⇄WETH wraps, read from Blockscout; LI.FI doesn't see these. */
const SEPOLIA_API = 'https://eth-sepolia.blockscout.com/api';
const SEPOLIA_ROUTER = '0x3bfa4769fb09eefc5a80d6e87c3b9c650f7ae48e';
const SEPOLIA_WETH = '0xfff9976782d46cc05630d1f6ebab18b2324d6b14';

interface BsTx { hash: string; from: string; to: string; value: string; input: string; timeStamp: string; isError?: string; txreceipt_status?: string }
interface BsTransfer { hash: string; from: string; to: string; value: string; tokenSymbol: string; tokenDecimal: string }

async function bs<T>(params: string): Promise<T[]> {
  const res = await fetch(`${SEPOLIA_API}?module=account&${params}`);
  if (!res.ok) return [];
  const j: { status?: string; result?: T[] | string } = await res.json();
  return Array.isArray(j.result) ? j.result : [];
}

async function fetchSepolia(address: string, owner: string): Promise<SwapRecord[]> {
  const me = address.toLowerCase();
  const [txs, transfers, internal] = await Promise.all([
    bs<BsTx>(`action=txlist&address=${me}&sort=desc&page=1&offset=200`),
    bs<BsTransfer>(`action=tokentx&address=${me}&sort=desc&page=1&offset=400`),
    bs<{ hash?: string; transactionHash?: string; to: string; value: string }>(`action=txlistinternal&address=${me}&sort=desc&page=1&offset=200`),
  ]);
  const out: SwapRecord[] = [];
  for (const tx of txs) {
    const to = tx.to?.toLowerCase();
    if (tx.from.toLowerCase() !== me || (to !== SEPOLIA_ROUTER && to !== SEPOLIA_WETH)) continue;
    const base = {
      hash: tx.hash, owner, fromChain: 'sepolia', toChain: 'sepolia', createdAt: Number(tx.timeStamp) * 1000,
      state: (tx.isError === '1' || tx.txreceipt_status === '0' ? 'failed' : 'done') as SwapState,
    };
    const eth = BigInt(tx.value || '0');
    if (to === SEPOLIA_WETH) {
      const sel = tx.input.slice(0, 10);
      if (sel === '0xd0e30db0' && eth > 0n) out.push({ ...base, fromSymbol: 'ETH', toSymbol: 'WETH', amount: formatUnits(eth, 18), toAmount: formatUnits(eth, 18), tool: 'wrap' });
      else if (sel === '0x2e1a7d4d') {
        const amt = formatUnits(BigInt('0x' + tx.input.slice(10, 74)), 18);
        out.push({ ...base, fromSymbol: 'WETH', toSymbol: 'ETH', amount: amt, toAmount: amt, tool: 'unwrap' });
      }
      continue;
    }
    // Router: what left the wallet (ETH value or a token) and what came back (a token, or ETH unwrapped).
    const mine = transfers.filter((t) => t.hash === tx.hash);
    const sent = mine.find((t) => t.from.toLowerCase() === me);
    const got = mine.find((t) => t.to.toLowerCase() === me);
    const ethBack = internal.filter((i) => (i.hash ?? i.transactionHash) === tx.hash && i.to.toLowerCase() === me).reduce((s, i) => s + BigInt(i.value || '0'), 0n);
    out.push({
      ...base, tool: 'uniswap',
      fromSymbol: eth > 0n ? 'ETH' : sent?.tokenSymbol ?? '?',
      amount: eth > 0n ? formatUnits(eth, 18) : sent ? units(sent.value, Number(sent.tokenDecimal)) : '0',
      toSymbol: got?.tokenSymbol ?? (ethBack > 0n ? 'ETH' : '?'),
      toAmount: got ? units(got.value, Number(got.tokenDecimal)) : formatUnits(ethBack, 18),
    });
  }
  return out;
}

interface State {
  items: SwapRecord[];
  loading: boolean;
  load: () => void;
  /** Pulls this wallet's swaps from LI.FI and merges them with the local list. */
  sync: (addresses: string[], owner: string) => Promise<void>;
  add: (r: Omit<SwapRecord, 'state' | 'createdAt'>) => void;
  update: (hash: string, p: Partial<SwapRecord>) => void;
  remove: (hash: string) => void;
  clear: (owner: string) => void;
  /** Re-checks every pending swap's status (LI.FI); testnet (Uniswap) swaps are final once sent. */
  refreshPending: () => Promise<void>;
}

export const useSwapHistory = create<State>((set, get) => ({
  items: [],
  loading: false,
  load: () => set({ items: read() }),
  async sync(addresses, owner) {
    set({ loading: true });
    const [lifi, sepolia] = await Promise.all([
      fetchLifi(addresses, owner),
      fetchSepolia(owner, owner).catch(() => [] as SwapRecord[]),
    ]);
    const remote = [...lifi, ...sepolia];
    const local = read();
    const byHash = new Map(local.map((x) => [x.hash.toLowerCase(), x]));
    for (const r of remote) {
      const k = r.hash.toLowerCase();
      const mine = byHash.get(k);
      // LI.FI is the source of truth for status; keep our local logos / amounts when it lacks them.
      byHash.set(k, mine ? { ...mine, state: r.state, receivingHash: r.receivingHash ?? mine.receivingHash, message: r.message ?? mine.message } : r);
    }
    const items = [...byHash.values()].sort((a, b) => b.createdAt - a.createdAt);
    write(items);
    set({ items, loading: false });
  },
  add: (r) => {
    const items = [{ ...r, state: 'pending' as SwapState, createdAt: Date.now() }, ...read().filter((x) => x.hash !== r.hash)];
    write(items);
    set({ items });
  },
  update: (hash, p) => {
    const items = read().map((x) => (x.hash === hash ? { ...x, ...p } : x));
    write(items);
    set({ items });
  },
  remove: (hash) => {
    const items = read().filter((x) => x.hash !== hash);
    write(items);
    set({ items });
  },
  clear: (owner) => {
    const items = read().filter((x) => x.owner !== owner);
    write(items);
    set({ items });
  },
  async refreshPending() {
    const pending = read().filter((x) => x.state === 'pending');
    await Promise.all(pending.map(async (x) => {
      const fromChain = getChain(x.fromChain);
      try {
        const st = await getSwapStatus({ fromChain, toChain: getChain(x.toChain), tool: x.tool } as any, x.hash);
        if (st.state !== 'pending' || st.receivingHash || st.message !== x.message) get().update(x.hash, { state: st.state, receivingHash: st.receivingHash, message: st.message });
      } catch { /* try again next time */ }
    }));
  },
}));
