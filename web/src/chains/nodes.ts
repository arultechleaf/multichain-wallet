import type { Chain } from '../constants/chains';
import { caip2 } from './caip';
import { HttpError, RpcError, getJson, getText, postJson, rpc } from './http';

/**
 * Node selection for every chain: the user's own node first (if set), then the default, then the
 * backups on other providers. Nodes that failed recently are tried last.
 */
let custom: Record<string, string> = {};
export const setCustomNodes = (nodes: Record<string, string>) => { custom = nodes; };
export const customNode = (chain: Chain): string | undefined => custom[chain.id];

/** url -> time of its last failure */
const badUrls = new Map<string, number>();
const BAD_TTL = 5 * 60_000;
const isBad = (url: string) => Date.now() - (badUrls.get(url) ?? 0) < BAD_TTL;
export const markBad = (url: string) => { badUrls.set(url, Date.now()); };

const configured = (chain: Chain) =>
  [...new Set([custom[chain.id], chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])].filter((u): u is string => !!u))];

export function nodeUrls(chain: Chain): string[] {
  const all = configured(chain);
  return [...all.filter((u) => !isBad(u)), ...all.filter(isBad)];
}

const BUSY = /rate.?limit|too many requests|free plan|paid plan|api key|unauthorized|capacity|node is behind|unhealthy/i;

/** True when the node itself is the problem (down, busy, refusing), false when it gave a real answer. */
export function isNodeFailure(e: unknown): boolean {
  if (e instanceof HttpError) return [401, 403, 404, 408, 429].includes(e.status) || e.status >= 500;
  if (e instanceof RpcError) return e.code === -32601 || e.code === 429 || BUSY.test(e.message);
  return true; // no connection, timeout, or a reply that isn't valid JSON
}

/**
 * Reads through the first node that answers. Only for reads: broadcasting goes through sendOnce,
 * which never signs twice. If every node fails, a real answer wins over a connection error.
 */
export async function withNodes<T>(chain: Chain, fn: (url: string) => Promise<T>): Promise<T> {
  let answer: unknown;
  let down: unknown;
  for (const url of nodeUrls(chain)) {
    try {
      return await fn(url);
    } catch (e) {
      if (isNodeFailure(e)) {
        // A 404 or "method not found" can just be something this node doesn't offer.
        const missing = (e instanceof HttpError && e.status === 404) || (e instanceof RpcError && e.code === -32601);
        if (!missing) markBad(url);
        down = e;
      } else answer ??= e;
    }
  }
  throw answer ?? down ?? new Error(`No ${chain.name} node configured`);
}

/** The TronGrid key goes to TronGrid only, never to another provider or the user's own node. */
export const tronHeaders = (url: string, apiKey?: string): Record<string, string> =>
  apiKey && /^https:\/\/([^/]+\.)?trongrid\.io(\/|$)/.test(url) ? { 'TRON-PRO-API-KEY': apiKey } : {};

/** TronGrid's account endpoints ("/v1/..."); plain Tron nodes don't have them, so those are skipped. */
export const tronGet = <T>(chain: Chain, path: string, apiKey?: string) =>
  withNodes(chain, async (url) => {
    const r = await getJson<T & { data?: unknown }>(`${url}${path}`, tronHeaders(url, apiKey));
    if (!Array.isArray(r.data)) throw new RpcError('This Tron node has no account index', -32601);
    return r as T;
  });

/* ---------- Health ---------- */

export interface NodeStatus {
  url: string;
  custom: boolean;
  state: 'ok' | 'behind' | 'wrong-chain' | 'down';
  latencyMs?: number;
  height?: number;
  /** Blocks (Solana: slots) behind the most advanced node. */
  behind?: number;
  error?: string;
}

interface TronBlock { blockID?: string; block_header?: { raw_data?: { number?: number } } }

/** CAIP-2 id of the network this node really serves, and its latest block. */
async function identify(chain: Chain, url: string): Promise<{ id: string; height: number }> {
  switch (chain.family) {
    case 'evm': {
      const [id, height] = await Promise.all([rpc<string>(url, 'eth_chainId', []), rpc<string>(url, 'eth_blockNumber', [])]);
      return { id: `eip155:${Number(id)}`, height: Number(height) };
    }
    case 'solana': {
      const [hash, height] = await Promise.all([rpc<string>(url, 'getGenesisHash', []), rpc<number>(url, 'getSlot', [])]);
      return { id: `solana:${hash.slice(0, 32)}`, height };
    }
    case 'bitcoin': {
      const [hash, height] = await Promise.all([getText(`${url}/block-height/0`), getText(`${url}/blocks/tip/height`)]);
      return { id: `bip122:${hash.trim().slice(0, 32)}`, height: Number(height) };
    }
    default: {
      const [genesis, now] = await Promise.all([
        postJson<TronBlock>(`${url}/wallet/getblockbynum`, { num: 0 }),
        postJson<TronBlock>(`${url}/wallet/getnowblock`, {}),
      ]);
      return { id: `tron:0x${(genesis.blockID ?? '').slice(-8)}`, height: now.block_header?.raw_data?.number ?? NaN };
    }
  }
}

export async function checkNode(chain: Chain, url: string): Promise<NodeStatus> {
  const base = { url, custom: url === custom[chain.id] };
  const start = Date.now();
  try {
    const { id, height } = await identify(chain, url);
    if (id !== caip2(chain)) return { ...base, state: 'wrong-chain', error: `This node serves ${id}, not ${caip2(chain)}` };
    if (!Number.isFinite(height)) throw new Error('The node did not report its latest block');
    return { ...base, state: 'ok', latencyMs: Date.now() - start, height };
  } catch (e) {
    return { ...base, state: 'down', error: e instanceof Error ? e.message : String(e) };
  }
}

/** Seconds per block, to turn "a minute behind" into blocks. */
const BLOCK_SECONDS: Record<string, number> = {
  ethereum: 12, sepolia: 12, arbitrum: 0.25, bnb: 0.45, 'bnb-testnet': 0.45, avalanche: 1, fuji: 1,
  solana: 0.4, 'solana-devnet': 0.4, tron: 3, 'tron-nile': 3,
};
const allowedLag = (chain: Chain) => (chain.family === 'bitcoin' ? 1 : Math.ceil(60 / (BLOCK_SECONDS[chain.id] ?? 2)));

/** Checks all nodes of a chain together. Unusable or out-of-sync ones move to the back of the queue. */
export async function checkNodes(chain: Chain): Promise<NodeStatus[]> {
  const list = await Promise.all(configured(chain).map((u) => checkNode(chain, u)));
  // The user's own node is compared with the public ones, so a wrong height there can't discredit them.
  const heights = (l: NodeStatus[]) => l.flatMap((n) => (n.height === undefined ? [] : [n.height]));
  const pub = heights(list.filter((n) => !n.custom));
  const best = Math.max(...(pub.length ? pub : heights(list)));
  return list.map((n): NodeStatus => {
    if (n.height === undefined) { markBad(n.url); return n; }
    const behind = Math.max(0, best - n.height);
    if (behind > allowedLag(chain)) { markBad(n.url); return { ...n, behind, state: 'behind' }; }
    badUrls.delete(n.url);
    return { ...n, behind };
  });
}

/** Cleans a node URL typed by the user, or explains what is wrong with it. */
export function normalizeNodeUrl(raw: string): string {
  const url = raw.trim().replace(/\/+$/, '');
  const m = /^(https?):\/\/([^/?#\s]+)([/?#]\S*)?$/i.exec(url);
  if (!m) throw new Error('Enter a full URL, e.g. https://node.example.com');
  if (m[2].includes('@')) throw new Error('User names and passwords in the URL are not supported');
  if (m[1].toLowerCase() === 'http' && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(m[2])) {
    throw new Error('The node must use https:// (http:// only works for localhost)');
  }
  return url;
}
