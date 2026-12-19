import type { Chain } from '../constants/chains';
import { rpc } from './http';
import { DEXES, type Pool } from './liquidity';

export const DAY = 86_400_000;

/** One swap in a pool, valued in the chain's coin. */
export interface PoolSwap { pair: string; time: number; volume: number; block: number }

/** keccak256("Swap(address,uint256,uint256,uint256,uint256,address)") */
const SWAP_TOPIC = '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
/** Blocks per eth_getLogs call: publicnode allows at most 10,000 (it refused 50,000). */
const STEP = 10_000;
const TTL = 60_000;

interface Log { address: string; blockNumber: string; data: string }

/** Swaps already read, kept in this browser so later visits only fetch new blocks. Public chain data. */
interface Saved { head: number; swaps: PoolSwap[] }
const storeKey = (chain: Chain, pools: Pool[]) => `pc.poolSwaps:${chain.id}:${pools.map((p) => p.pair.slice(2, 8)).join('-')}`;
function load(key: string): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Number.isFinite(v?.head) && Array.isArray(v.swaps) ? v : null;
  } catch { return null; }
}
function save(key: string, v: Saved) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked: just slower */ }
}
/** Swaps from the previous visit, to show at once while the new ones load. */
export const savedSwaps = (chain: Chain, pools: Pool[]) => load(storeKey(chain, pools))?.swaps ?? null;

const cache = new Map<string, { at: number; value: Promise<PoolSwap[]> }>();

/** Every swap in `pools` over the last 7 days, read from the chain. Shared and cached for a minute. */
export function weekSwaps(chain: Chain, pools: Pool[]): Promise<PoolSwap[]> {
  const key = `${chain.id}:${pools.map((p) => p.pair).join()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const value = read(chain, pools);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

async function read(chain: Chain, pools: Pool[]): Promise<PoolSwap[]> {
  if (!pools.length) return [];
  const logNode = DEXES[chain.id]?.logNode;
  if (!logNode) throw new Error('Volume is not tracked on this network');
  // Block times are steady, so each log's time is interpolated between two known blocks. Both come
  // from the log node: the app's general node can be a backup that has pruned old blocks.
  const block = async (tag: string) => {
    const b = await rpc<{ number: string; timestamp: string }>(logNode, 'eth_getBlockByNumber', [tag, false]);
    return { number: Number(b.number), timestamp: Number(b.timestamp) };
  };
  const head = await block('latest');
  const GAP = 100_000;
  const past = await block(`0x${Math.max(0, head.number - GAP).toString(16)}`);
  const msPerBlock = ((head.timestamp - past.timestamp) * 1000) / (head.number - past.number);
  const weekAgo = Math.max(0, head.number - Math.ceil((7 * DAY) / msPerBlock));
  const key = storeKey(chain, pools);
  const old = load(key);
  // Re-read the last few saved blocks too, in case the chain reorganised them.
  const first = old && old.head <= head.number ? Math.max(weekAgo, old.head - 50) : weekAgo;
  const kept = old ? old.swaps.filter((s) => s.block < first && s.block >= weekAgo) : [];
  const nativeFirst = new Map(pools.map((p) => [p.pair.toLowerCase(), p.nativeFirst]));

  const ranges: [number, number][] = [];
  for (let to = head.number; to > first; to -= STEP) ranges.push([Math.max(first, to - STEP + 1), to]);
  const logs: Log[] = [];
  const worker = async () => {
    for (let r = ranges.shift(); r; r = ranges.shift()) {
      const params = [{ address: pools.map((p) => p.pair), topics: [SWAP_TOPIC], fromBlock: `0x${r[0].toString(16)}`, toBlock: `0x${r[1].toString(16)}` }];
      logs.push(...(await rpc<Log[]>(logNode, 'eth_getLogs', params)
        .catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(() => rpc<Log[]>(logNode, 'eth_getLogs', params)))));
    }
  };
  await Promise.all(Array.from({ length: 10 }, worker));

  const fresh = logs.map((l): PoolSwap => {
    const word = (i: number) => BigInt(`0x${l.data.slice(2 + i * 64, 66 + i * 64)}`); // in0, in1, out0, out1
    const i = nativeFirst.get(l.address.toLowerCase()) ? 0 : 1;
    const paid = word(i), got = word(i + 2);
    return {
      pair: l.address.toLowerCase(),
      time: head.timestamp * 1000 - (head.number - Number(l.blockNumber)) * msPerBlock,
      volume: Number(paid > got ? paid : got) / 1e18,
      block: Number(l.blockNumber),
    };
  });
  const swaps = [...kept, ...fresh];
  save(key, { head: head.number, swaps });
  return swaps;
}

export const volumeSince = (swaps: PoolSwap[], since: number) => swaps.reduce((s, x) => (x.time >= since ? s + x.volume : s), 0);
