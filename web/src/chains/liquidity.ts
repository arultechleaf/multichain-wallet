import { Contract, Interface, formatUnits, parseEther, parseUnits } from 'ethers';
import type { Chain } from '../constants/chains';
import { evmProvider, evmSigner } from './evm';
import { PANCAKE } from './swap';
import { type Token, tokensFor } from './tokens';

/**
 * Uniswap-V2-style liquidity: the chain's coin + one token. Only existing pools: in an empty pool the
 * first deposit would set the price. Router, factory and wrapped coin were checked on chain.
 */
export interface Dex {
  name: string;
  router: string;
  /** Wrapped coin (WBNB, WETH, WPOL). */
  weth: string;
  /** Swap fee paid to liquidity providers' pools, as a fraction. */
  fee: number;
  /** Node for the volume chart (eth_getLogs over the last week); it must serve logs a week old (publicnode Ethereum refuses those without a token). Absent where a week of swaps is too much to read. */
  logNode?: string;
  /** Coin kept back for gas when depositing (approve + add). */
  gasReserve: number;
}
export const DEXES: Record<string, Dex> = {
  'bnb-testnet': { name: 'PancakeSwap V2', ...PANCAKE['bnb-testnet'], fee: 0.002, logNode: 'https://bsc-testnet-rpc.publicnode.com', gasReserve: 0.002 },
  bnb: { name: 'PancakeSwap V2', router: '0x10ED43C718714eb63d5aA57B78B54704E256024E', weth: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', fee: 0.0025, gasReserve: 0.002 },
  ethereum: { name: 'Uniswap V2', router: '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D', weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', fee: 0.003, logNode: 'https://rpc.mevblocker.io', gasReserve: 0.01 },
  polygon: { name: 'QuickSwap V2', router: '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff', weth: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', fee: 0.003, logNode: 'https://polygon-bor-rpc.publicnode.com', gasReserve: 0.2 },
};
export const dexFor = (c: Chain) => DEXES[c.id];
const ROUTER = [
  'function factory() view returns (address)',
  'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256, uint256, uint256)',
  'function removeLiquidityETH(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) returns (uint256, uint256)',
];
const FACTORY = new Interface(['function getPair(address, address) view returns (address)']);
const PAIR = new Interface([
  'function getReserves() view returns (uint112, uint112, uint32)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
]);
/** Multicall3 (same address on every EVM chain): many reads in one request, all from the same block. */
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const AGGREGATE = ['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[])'];
const ERC20 = [
  'function allowance(address, address) view returns (uint256)',
  'function approve(address, uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
];
const SLIPPAGE_BPS = 100n; // 1%
const withSlippage = (v: bigint) => (v * (10_000n - SLIPPAGE_BPS)) / 10_000n;
const deadline = () => Math.floor(Date.now() / 1000) + 20 * 60;

export const liquiditySupported = (c: Chain) => !!DEXES[c.id];

/** Tokens that can be paired with the chain's coin (not the wrapped coin itself). */
export const liquidityTokens = (c: Chain): Token[] =>
  tokensFor(c).filter((t) => t.contract.toLowerCase() !== DEXES[c.id]?.weth.toLowerCase());

export interface Pool {
  pair: string;
  /** True when the wrapped coin is the pair's token0. */
  nativeFirst: boolean;
  reserveNative: bigint;
  reserveToken: bigint;
  totalSupply: bigint;
  /** This wallet's pool (LP) tokens, and what they are worth now. */
  lp: bigint;
  myNative: bigint;
  myToken: bigint;
  tokenBalance: bigint;
}

type Read = [target: string, abi: Interface, method: string, args?: unknown[]];

async function readAll(chain: Chain, reads: Read[]) {
  const multicall = new Contract(MULTICALL, AGGREGATE, await evmProvider(chain));
  const out: { returnData: string }[] = await multicall.aggregate3(
    reads.map(([target, abi, method, args]) => ({ target, allowFailure: false, callData: abi.encodeFunctionData(method, args ?? []) })));
  return out.map((x, i) => reads[i][1].decodeFunctionResult(reads[i][2], x.returnData));
}

/** Pair contract and coin order per token. Neither ever changes, so they are looked up once. */
const pairs = new Map<string, { pair: string; nativeFirst: boolean }>();
const factories = new Map<string, string>();

async function findPairs(chain: Chain, tokens: Token[]) {
  const p = DEXES[chain.id];
  const missing = tokens.filter((t) => !pairs.has(`${chain.id}:${t.contract}`));
  if (!missing.length) return;
  let factory = factories.get(chain.id);
  if (!factory) {
    factory = (await new Contract(p.router, ROUTER, await evmProvider(chain)).factory()) as string;
    factories.set(chain.id, factory);
  }
  const found = await readAll(chain, missing.map((t): Read => [factory, FACTORY, 'getPair', [t.contract, p.weth]]));
  missing.forEach((t, i) => {
    const pair: string = found[i][0];
    // A pair's token0 is always the lower of the two addresses.
    if (!/^0x0+$/.test(pair)) pairs.set(`${chain.id}:${t.contract}`, { pair, nativeFirst: p.weth.toLowerCase() < t.contract.toLowerCase() });
  });
}

/** Current state of every funded pool among `tokens` (each paired with the chain's coin), in one request. */
export async function getPools(chain: Chain, tokens: Token[], owner: string): Promise<{ token: Token; pool: Pool }[]> {
  await findPairs(chain, tokens);
  const known = tokens.flatMap((token) => {
    const at = pairs.get(`${chain.id}:${token.contract}`);
    return at ? [{ token, ...at }] : [];
  });
  if (!known.length) return [];
  const data = await readAll(chain, known.flatMap(({ token, pair }): Read[] => [
    [pair, PAIR, 'getReserves'], [pair, PAIR, 'totalSupply'], [pair, PAIR, 'balanceOf', [owner]], [token.contract, PAIR, 'balanceOf', [owner]],
  ]));
  return known.flatMap(({ token, pair, nativeFirst }, i) => {
    const [reserves, [totalSupply], [lp], [tokenBalance]] = data.slice(i * 4, i * 4 + 4);
    const reserveNative: bigint = reserves[nativeFirst ? 0 : 1];
    const reserveToken: bigint = reserves[nativeFirst ? 1 : 0];
    if (reserveNative === 0n || reserveToken === 0n || totalSupply === 0n) return [];
    return [{ token, pool: {
      pair, nativeFirst, reserveNative, reserveToken, totalSupply, lp, tokenBalance,
      myNative: (reserveNative * lp) / totalSupply,
      myToken: (reserveToken * lp) / totalSupply,
    } }];
  });
}

/** Pool state for `token` + the chain's coin, or null when there is no funded pool. */
export const getPool = async (chain: Chain, token: Token, owner: string): Promise<Pool | null> =>
  (await getPools(chain, [token], owner))[0]?.pool ?? null;

/** The other side of a deposit at the pool's current ratio. */
export function matchAmount(pool: Pool, token: Token, side: 'native' | 'token', amount: string): string {
  return side === 'native'
    ? formatUnits((parseEther(amount) * pool.reserveToken) / pool.reserveNative, token.decimals)
    : formatUnits((parseUnits(amount, token.decimals) * pool.reserveNative) / pool.reserveToken, 18);
}

/**
 * Lets the router spend exactly `need` (not unlimited). Returns the nonce for the next transaction:
 * ethers briefly caches the account's count, so right after an approval it can still be the old one.
 */
async function approve(signer: ReturnType<typeof evmSigner>, contract: string, spender: string, need: bigint): Promise<number | undefined> {
  const t = new Contract(contract, ERC20, signer);
  if ((await t.allowance(signer.address, spender)) >= need) return undefined;
  const tx = await t.approve(spender, need);
  await tx.wait();
  return tx.nonce + 1;
}

/** Deposits both sides. Resolves with the hash once broadcast; `wait` resolves when mined and throws if it reverted. */
export async function addLiquidity(seed: Uint8Array, chain: Chain, token: Token, native: string, amount: string) {
  const { router } = DEXES[chain.id];
  const signer = evmSigner(seed, chain).connect(await evmProvider(chain));
  const eth = parseEther(native), tok = parseUnits(amount, token.decimals);
  const nonce = await approve(signer, token.contract, router, tok);
  const tx = await new Contract(router, ROUTER, signer).addLiquidityETH(
    token.contract, tok, withSlippage(tok), withSlippage(eth), signer.address, deadline(), { value: eth, nonce });
  return { hash: tx.hash as string, wait: async () => { await tx.wait(); } };
}

/** Withdraws `percent` (1-100) of this wallet's share, at the pool's latest state. */
export async function removeLiquidity(seed: Uint8Array, chain: Chain, token: Token, percent: number) {
  const { router } = DEXES[chain.id];
  const signer = evmSigner(seed, chain).connect(await evmProvider(chain));
  const before = await getPool(chain, token, signer.address);
  if (!before || before.lp === 0n) throw new Error('You have no liquidity in this pool');
  const part = (v: bigint) => (v * BigInt(percent)) / 100n;
  const lp = part(before.lp);
  const nonce = await approve(signer, before.pair, router, lp);
  const pool = (await getPool(chain, token, signer.address)) ?? before; // approval takes time: refresh the limits
  const tx = await new Contract(router, ROUTER, signer).removeLiquidityETH(
    token.contract, lp, withSlippage((pool.reserveToken * lp) / pool.totalSupply), withSlippage((pool.reserveNative * lp) / pool.totalSupply),
    signer.address, deadline(), { nonce });
  return { hash: tx.hash as string, wait: async () => { await tx.wait(); } };
}
