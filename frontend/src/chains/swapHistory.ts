import { formatUnits } from 'ethers';
import { CHAINS } from '../constants/chains';
import type { SwapState } from './swap';

/** One swap made by this wallet (public data only). */
export interface SwapRecord {
  hash: string;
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

const units = (amount?: string, decimals?: number) => {
  if (!amount || decimals == null) return '0';
  try { return formatUnits(BigInt(amount), decimals); } catch { return '0'; }
};

async function getJ<T>(url: string): Promise<T | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/* ---------- LI.FI: mainnet + cross-chain swaps, from any device ---------- */

const LIFI_IDS: Record<number, string> = { 1151111081099710: 'solana', 20000000000001: 'bitcoin', 728126428: 'tron' };
const chainFromLifi = (id: number) => LIFI_IDS[id] ?? CHAINS.find((c) => !c.testnet && c.chainId === id)?.id;

interface LifiSide { txHash?: string; chainId?: number; amount?: string; timestamp?: number; token?: { symbol?: string; decimals?: number; logoURI?: string } }
interface LifiTransfer { status?: string; substatus?: string; substatusMessage?: string; tool?: string; sending?: LifiSide; receiving?: LifiSide }

async function fromLifi(addresses: string[]): Promise<SwapRecord[]> {
  const out: SwapRecord[] = [];
  await Promise.all([...new Set(addresses)].map(async (a) => {
    const j = await getJ<{ transfers?: LifiTransfer[] }>(`https://li.quest/v1/analytics/transfers?wallet=${encodeURIComponent(a)}`);
    for (const t of j?.transfers ?? []) {
      const s = t.sending;
      const r = t.receiving;
      const fromChain = s?.chainId != null ? chainFromLifi(s.chainId) : undefined;
      if (!s?.txHash || !fromChain) continue;
      out.push({
        hash: s.txHash, fromChain, toChain: (r?.chainId != null && chainFromLifi(r.chainId)) || fromChain,
        fromSymbol: s.token?.symbol ?? '?', toSymbol: r?.token?.symbol ?? '?',
        fromLogo: s.token?.logoURI, toLogo: r?.token?.logoURI,
        amount: units(s.amount, s.token?.decimals), toAmount: units(r?.amount, r?.token?.decimals),
        tool: t.tool ?? 'lifi', createdAt: (s.timestamp ?? 0) * 1000 || Date.now(),
        state: t.status === 'DONE' ? (t.substatus === 'REFUNDED' ? 'refunded' : 'done') : t.status === 'FAILED' ? 'failed' : 'pending',
        receivingHash: r?.txHash, message: t.substatusMessage,
      });
    }
  }));
  return out;
}

/* ---------- Sepolia: Uniswap V3 router swaps + ETH⇄WETH, via Blockscout ---------- */

const BS = 'https://eth-sepolia.blockscout.com/api?module=account&';
const ROUTER = '0x3bfa4769fb09eefc5a80d6e87c3b9c650f7ae48e';
const WETH = '0xfff9976782d46cc05630d1f6ebab18b2324d6b14';

interface BsTx { hash: string; from: string; to: string; value: string; input: string; timeStamp: string; isError?: string; txreceipt_status?: string }
interface BsTransfer { hash: string; from: string; to: string; value: string; tokenSymbol: string; tokenDecimal: string }
interface BsInternal { hash?: string; transactionHash?: string; to: string; value: string }

const bs = async <T>(q: string) => {
  const j = await getJ<{ result?: T[] | string }>(BS + q);
  return Array.isArray(j?.result) ? j!.result : [];
};

async function fromSepolia(address: string): Promise<SwapRecord[]> {
  const me = address.toLowerCase();
  const [txs, transfers, internal] = await Promise.all([
    bs<BsTx>(`action=txlist&address=${me}&sort=desc&page=1&offset=200`),
    bs<BsTransfer>(`action=tokentx&address=${me}&sort=desc&page=1&offset=400`),
    bs<BsInternal>(`action=txlistinternal&address=${me}&sort=desc&page=1&offset=200`),
  ]);
  const out: SwapRecord[] = [];
  for (const tx of txs) {
    const to = tx.to?.toLowerCase();
    if (tx.from.toLowerCase() !== me || (to !== ROUTER && to !== WETH)) continue;
    const base = {
      hash: tx.hash, fromChain: 'sepolia', toChain: 'sepolia', createdAt: Number(tx.timeStamp) * 1000,
      state: (tx.isError === '1' || tx.txreceipt_status === '0' ? 'failed' : 'done') as SwapState,
    };
    const eth = BigInt(tx.value || '0');
    if (to === WETH) {
      const sel = tx.input.slice(0, 10);
      if (sel === '0xd0e30db0' && eth > 0n) out.push({ ...base, fromSymbol: 'ETH', toSymbol: 'WETH', amount: formatUnits(eth, 18), toAmount: formatUnits(eth, 18), tool: 'wrap' });
      else if (sel === '0x2e1a7d4d') {
        const amt = formatUnits(BigInt('0x' + tx.input.slice(10, 74)), 18);
        out.push({ ...base, fromSymbol: 'WETH', toSymbol: 'ETH', amount: amt, toAmount: amt, tool: 'unwrap' });
      }
      continue;
    }
    const mine = transfers.filter((t) => t.hash === tx.hash);
    const sent = mine.find((t) => t.from.toLowerCase() === me);
    const got = mine.find((t) => t.to.toLowerCase() === me);
    const ethBack = internal
      .filter((i) => (i.hash ?? i.transactionHash) === tx.hash && i.to.toLowerCase() === me)
      .reduce((s, i) => s + BigInt(i.value || '0'), 0n);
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

/**
 * This wallet's swaps: LI.FI (mainnet + cross-chain, any device) and Sepolia (on-chain).
 * `addresses` = receive address per chain id; `extra` = swaps just made in this session.
 */
export async function loadSwapHistory(addresses: Record<string, string>, extra: SwapRecord[] = []): Promise<SwapRecord[]> {
  const lookup = ['ethereum', 'solana', 'bitcoin', 'tron'].map((id) => addresses[id]).filter(Boolean);
  const [lifi, sepolia] = await Promise.all([
    fromLifi(lookup),
    addresses.sepolia ? fromSepolia(addresses.sepolia).catch(() => []) : Promise.resolve([]),
  ]);
  const byHash = new Map<string, SwapRecord>();
  for (const r of [...extra, ...lifi, ...sepolia]) {
    const k = r.hash.toLowerCase();
    const prev = byHash.get(k);
    byHash.set(k, prev ? { ...prev, state: r.state, receivingHash: r.receivingHash ?? prev.receivingHash, message: r.message ?? prev.message } : r);
  }
  return [...byHash.values()].sort((a, b) => b.createdAt - a.createdAt);
}
