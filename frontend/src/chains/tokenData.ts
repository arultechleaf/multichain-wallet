import { tokensFor } from './tokens';
import { formatUnits } from 'ethers';
import type { Chain } from '../constants/chains';
import { getJson, rpc } from './http';
import { tronGet, withNodes } from './nodes';
import { isNative, lifiChain } from './swap';
import { Token, tokenBalances } from './tokens';

/**
 * Live token data from LI.FI (keyless): every token LI.FI can route per network, with USD price
 * and logo; plus the tokens this wallet actually holds.
 */
const API = 'https://li.quest/v1';

export interface LiveToken extends Token {
  logoURI?: string;
  priceUSD?: number;
  /** false for tokens no security provider has checked yet (shown with a warning). */
  verified: boolean;
}

export interface Holding { token: LiveToken; balance: string; usd?: number }

interface LifiToken { address: string; symbol: string; name: string; decimals: number; priceUSD?: string; logoURI?: string; verificationStatus?: string }

const toLive = (t: LifiToken): LiveToken => ({
  symbol: t.symbol, name: t.name, contract: t.address, decimals: t.decimals, logoURI: t.logoURI,
  priceUSD: t.priceUSD ? Number(t.priceUSD) : undefined, verified: t.verificationStatus === 'verified',
});

const LIST_TTL = 10 * 60_000;
const lists = new Map<string, { at: number; p: Promise<LiveToken[]> }>();

/** Every routable token on `chain`, flagged (scam/spam) tokens removed. Cached 10 minutes. */
export function tokenList(chain: Chain): Promise<LiveToken[]> {
  // LI.FI has no testnets (HTTP 400): use the app's fixed list (the swap's PancakeSwap/Uniswap tokens).
  if (chain.testnet) {
    return Promise.resolve(tokensFor(chain).map((t) => ({
      symbol: t.symbol, name: t.name, contract: t.contract, decimals: t.decimals, verified: true, priceUSD: t.usd,
    })));
  }
  const hit = lists.get(chain.id);
  if (hit && Date.now() - hit.at < LIST_TTL) return hit.p;
  const key = lifiChain(chain);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  const p = fetch(`${API}/tokens?chains=${key}`, { signal: ctrl.signal })
    .then((res) => {
      if (!res.ok) throw new Error(`Token list HTTP ${res.status}`);
      return res.json() as Promise<{ tokens: Record<string, LifiToken[]> }>;
    })
    .finally(() => clearTimeout(timer))
    .then((r) =>
    (Object.values(r.tokens)[0] ?? []).filter((t) => t.verificationStatus !== 'flagged').map(toLive),
  );
  lists.set(chain.id, { at: Date.now(), p });
  p.catch(() => lists.delete(chain.id));
  return p;
}

/** Current USD price of one token (null when unknown). */
export async function tokenPrice(chain: Chain, contract: string): Promise<number | null> {
  // LI.FI has no testnets (HTTP 400): use the app's fixed price, if any.
  if (chain.testnet) {
    const t = tokensFor(chain).find((k) => k.contract.toLowerCase() === contract.toLowerCase());
    return t?.usd ?? null;
  }
  try {
    const t = await getJson<LifiToken>(`${API}/token?chain=${lifiChain(chain)}&token=${contract}`);
    return t.priceUSD ? Number(t.priceUSD) : null;
  } catch {
    return null;
  }
}

const SPL_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VeyvUqQ5Qe6TrvC1Cw3E8oVxH7J3'];

/** Raw balances keyed by contract / mint (lower-cased for EVM). */
async function heldRaw(chain: Chain, owner: string): Promise<Record<string, bigint>> {
  const out: Record<string, bigint> = {};
  if (chain.family === 'evm' && !chain.testnet) {
    const r = await getJson<{ balances: Record<string, { address: string; amount: string }[]> }>(`${API}/wallets/${owner}/balances?extended=true`);
    for (const b of r.balances[String(chain.chainId)] ?? []) out[b.address.toLowerCase()] = BigInt(b.amount);
  } else if (chain.family === 'solana') {
    for (const programId of SPL_PROGRAMS) {
      const r = await withNodes(chain, (u) => rpc<{ value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string } } } } } }[] }>(
        u, 'getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      ));
      for (const a of r.value) {
        const { mint, tokenAmount } = a.account.data.parsed.info;
        out[mint] = (out[mint] ?? 0n) + BigInt(tokenAmount.amount);
      }
    }
  } else if (chain.family === 'tron') {
    const key = process.env.EXPO_PUBLIC_TRONGRID_API_KEY;
    const r = await tronGet<{ data?: { trc20?: Record<string, string>[] }[] }>(chain, `/v1/accounts/${owner}`, key);
    for (const m of r.data?.[0]?.trc20 ?? []) for (const [c, v] of Object.entries(m)) out[c] = BigInt(v);
  }
  return out;
}

const norm = (chain: Chain, c: string) => (chain.family === 'evm' ? c.toLowerCase() : c);

/**
 * Tokens (not the chain's own coin) this wallet holds on `chain`, matched against the live list for
 * symbol, logo and price, sorted by USD value. Unknown tokens (not in the list) are skipped:
 * they're usually airdropped spam. Testnets use the app's fixed token list.
 */
export async function holdings(chain: Chain, owner: string): Promise<Holding[]> {
  if (chain.testnet || chain.family === 'bitcoin') {
    const known = await tokenBalances(chain, owner);
    return known
      .filter((k) => Number(k.balance) > 0)
      .map((k) => ({ token: { ...k.token, verified: true, priceUSD: k.token.usd }, balance: k.balance, usd: k.token.usd ? k.token.usd * Number(k.balance) : undefined }));
  }
  const [raw, list] = await Promise.all([heldRaw(chain, owner), tokenList(chain)]);
  const byContract = new Map(list.map((t) => [norm(chain, t.contract), t]));
  const out: Holding[] = [];
  for (const [c, amount] of Object.entries(raw)) {
    const token = byContract.get(norm(chain, c));
    if (!token || amount === 0n || isNative(token)) continue;
    const balance = formatUnits(amount, token.decimals);
    out.push({ token, balance, usd: token.priceUSD != null ? token.priceUSD * Number(balance) : undefined });
  }
  return out.sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
}
