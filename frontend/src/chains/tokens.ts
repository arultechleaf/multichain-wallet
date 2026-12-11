import { formatUnits } from 'ethers';
import type { Chain } from '../constants/chains';
import { getJson, rpc } from './http';

/** A fungible token on one chain (ERC-20 / BEP-20, TRC-20, SPL). */
export interface Token {
  symbol: string;
  name: string;
  /** EVM / Tron contract address, or Solana mint. */
  contract: string;
  decimals: number;
  /** USD price when fixed (stablecoins); otherwise unknown. */
  usd?: number;
}

const usdt = (contract: string, decimals: number): Token => ({ symbol: 'USDT', name: 'Tether USD', contract, decimals, usd: 1 });
const usdc = (contract: string, decimals: number): Token => ({ symbol: 'USDC', name: 'USD Coin', contract, decimals, usd: 1 });

/** Official contracts per mainnet, each checked on-chain (symbol + decimals). Sepolia: Circle's test USDC and Uniswap's WETH. */
export const TOKENS: Record<string, Token[]> = {
  ethereum: [usdt('0xdAC17F958D2ee523a2206206994597C13D831ec7', 6), usdc('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 6)],
  bnb: [usdt('0x55d398326f99059fF775485246999027B3197955', 18), usdc('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 18)],
  polygon: [usdt('0xc2132D05D31c914a87C6611C10748AEb04B58e8F', 6), usdc('0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 6)],
  arbitrum: [usdt('0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 6), usdc('0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 6)],
  optimism: [usdt('0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', 6), usdc('0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', 6)],
  base: [usdc('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 6)],
  avalanche: [usdt('0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7', 6), usdc('0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', 6)],
  // Tron: USDT only (Circle discontinued USDC on Tron; that contract now reports USDCOLD).
  tron: [usdt('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 6)],
  sepolia: [
    { symbol: 'USDC', name: 'USD Coin (test)', contract: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', decimals: 6 },
    { symbol: 'WETH', name: 'Wrapped Ether', contract: '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14', decimals: 18 },
  ],
  amoy: [
    { symbol: 'WPOL', name: 'Wrapped Polygon', contract: '0x360ad4f9a9A8EFe9A8DCB5f461c4Cc1047E1Dcf9', decimals: 18 },
  ],
  'bnb-testnet': [
    { symbol: 'BUSD', name: 'BUSD Token (test)', contract: '0x78867BbEeF44f2326bF8DDd1941a4439382EF2A7', decimals: 18 },
    { symbol: 'USDT', name: 'Tether USD (test)', contract: '0x7ef95a0FEE0Dd31b22626fA2e10Ee6A223F8a684', decimals: 18 },
    { symbol: 'USDC', name: 'USD Coin (test)', contract: '0x64544969ed7EBf5f083679233325356EbE738930', decimals: 18 },
    { symbol: 'CAKE', name: 'PancakeSwap Token (test)', contract: '0xFa60D973F7642B748046464e165A65B7323b0DEE', decimals: 18 },
    { symbol: 'WBNB', name: 'Wrapped BNB', contract: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd', decimals: 18 },
  ],
  solana: [usdt('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 6), usdc('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 6)],
};

export const tokensFor = (chain: Chain) => TOKENS[chain.id] ?? [];

/** First URL that answers, so one rate-limited host doesn't hide balances. */
async function firstOk<T>(urls: string[], fn: (url: string) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const u of urls) {
    try {
      return await fn(u);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** ERC-20 balanceOf(owner) via eth_call. */
async function evmBalances(chain: Chain, owner: string, tokens: Token[]) {
  const data = `0x70a08231${owner.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
  const urls = [chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])];
  return Promise.all(tokens.map(async (t) => {
    const hex = await firstOk(urls, (u) => rpc<string>(u, 'eth_call', [{ to: t.contract, data }, 'latest']));
    return formatUnits(BigInt(hex && hex !== '0x' ? hex : '0x0'), t.decimals);
  }));
}

/** TRC-20 balances from TronGrid's account endpoint (one request for all tokens). */
async function tronBalances(chain: Chain, owner: string, tokens: Token[]) {
  const key = process.env.EXPO_PUBLIC_TRONGRID_API_KEY;
  const res = await getJson<{ data?: { trc20?: Record<string, string>[] }[] }>(`${chain.rpcUrl}/v1/accounts/${owner}`, key ? { 'TRON-PRO-API-KEY': key } : {});
  const held: Record<string, string> = Object.assign({}, ...(res.data?.[0]?.trc20 ?? []));
  return tokens.map((t) => formatUnits(BigInt(held[t.contract] ?? '0'), t.decimals));
}

/** SPL balances: sum of the owner's token accounts for each mint. */
async function solanaBalances(chain: Chain, owner: string, tokens: Token[]) {
  // Main RPC only: the public backup refuses indexed calls like getTokenAccountsByOwner.
  const urls = [chain.rpcUrl];
  return Promise.all(tokens.map(async (t) => {
    const r = await firstOk(urls, (u) => rpc<{ value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] }>(
      u, 'getTokenAccountsByOwner', [owner, { mint: t.contract }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
    ));
    const raw = r.value.reduce((sum, a) => sum + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
    return formatUnits(raw, t.decimals);
  }));
}

/** Decimal balance per token for `owner` on `chain` (same order as tokensFor(chain)). */
export async function tokenBalances(chain: Chain, owner: string): Promise<{ token: Token; balance: string }[]> {
  const tokens = tokensFor(chain);
  if (!tokens.length) return [];
  const amounts =
    chain.family === 'evm' ? await evmBalances(chain, owner, tokens)
    : chain.family === 'tron' ? await tronBalances(chain, owner, tokens)
    : chain.family === 'solana' ? await solanaBalances(chain, owner, tokens)
    : tokens.map(() => '0');
  return tokens.map((token, i) => ({ token, balance: amounts[i] }));
}
