import { Contract, Interface, formatUnits, parseUnits } from 'ethers';
import { CHAINS, type Chain } from '../constants/chains';
import { btcSignAndSendPsbt } from './bitcoin';
import { evmProvider, evmSendOnce, evmSigner } from './evm';
import { getJson } from './http';
import { signAndSendRaw } from './solana';
import { Token, tokensFor } from './tokens';
import { tronApprove, tronSignAndSendRaw } from './tron';

/**
 * Swaps through LI.FI (li.quest), a keyless aggregator: same-chain DEX routes and cross-chain
 * bridge + swap routes across EVM, Solana, Tron and Bitcoin. Transactions are built by LI.FI,
 * checked and signed on-device; the recovery phrase never leaves the phone.
 */
const API = 'https://li.quest/v1';

/** LI.FI's id for each chain's own coin. */
const NATIVE: Record<Chain['family'], string> = {
  evm: '0x0000000000000000000000000000000000000000',
  solana: '11111111111111111111111111111111',
  tron: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
  bitcoin: 'bitcoin',
};
const NATIVES = new Set(Object.values(NATIVE));
export const isNative = (t: Token) => NATIVES.has(t.contract);

/**
 * Testnets: LI.FI has no testnet liquidity, so swaps go straight to Uniswap V3 (SwapRouter02 +
 * QuoterV2). ETH <-> WETH is a 1:1 wrap through the WETH contract and always works.
 */
const UNISWAP: Record<string, { router: string; quoter: string; weth: string }> = {
  sepolia: {
    router: '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E',
    quoter: '0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3',
    weth: '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14',
  },
};

/** PancakeSwap V2 on BSC Testnet (router.WETH() is WBNB). */
export const PANCAKE: Record<string, { router: string; weth: string }> = {
  'bnb-testnet': { router: '0xD99D1c33F9fC3444f8101754aBC46c52416550D1', weth: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd' },
};
const V2 = new Interface([
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[])',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[])',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[])',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[])',
]);
/** Polygon Amoy has no maintained DEX, so only the coin's 1:1 wrap (POL <-> WPOL) is offered. */
const WRAP_ONLY: Record<string, { wrapped: string; symbol: string }> = {
  amoy: { wrapped: '0x360ad4f9a9A8EFe9A8DCB5f461c4Cc1047E1Dcf9', symbol: 'WPOL' },
};
/** Swaps built locally (testnet DEXes and wraps), not by LI.FI. */
const isLocal = (c: Chain) => !!UNISWAP[c.id] || !!PANCAKE[c.id] || !!WRAP_ONLY[c.id];

export const swapSupported = (c: Chain) => !c.testnet || isLocal(c);

/** Chains a swap from `c` can land on: every supported mainnet, or the testnet itself. */
export const swapDestinations = (c: Chain): Chain[] =>
  c.testnet ? [c] : CHAINS.filter((x) => !x.testnet && swapSupported(x));

/** The chain's coin plus its known tokens. */
export function swapAssets(c: Chain): Token[] {
  const native: Token = { symbol: c.symbol, name: c.name, contract: NATIVE[c.family], decimals: c.decimals };
  return [native, ...tokensFor(c)];
}

const QUOTER = ['function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns (uint256 amountOut,uint160,uint32,uint256)'];
const ROUTER = new Interface([
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function multicall(uint256 deadline, bytes[] data) payable returns (bytes[])',
]);
const WETH = new Interface(['function deposit() payable', 'function withdraw(uint256)']);
/** SwapRouter02's placeholder for "keep the output in the router" (then unwrapped to ETH). */
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const FEES = [100, 500, 3000, 10000];

/** Uniswap V3 quote on a testnet, returned in LI.FI's shape so execution is shared. */
async function uniswapQuote(r: QuoteRequest): Promise<LifiQuote> {
  const u = UNISWAP[r.fromChain.id];
  const amountIn = parseUnits(r.amount, r.from.decimals);
  const tokenIn = isNative(r.from) ? u.weth : r.from.contract;
  const tokenOut = isNative(r.to) ? u.weth : r.to.contract;

  // ETH <-> WETH: wrap / unwrap, 1:1.
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
    const wrap = isNative(r.from);
    return {
      tool: wrap ? 'WETH wrap' : 'WETH unwrap',
      estimate: { toAmount: amountIn.toString(), toAmountMin: amountIn.toString() },
      transactionRequest: { to: u.weth, data: wrap ? WETH.encodeFunctionData('deposit') : WETH.encodeFunctionData('withdraw', [amountIn]), value: wrap ? amountIn.toString() : '0' },
    };
  }

  const quoter = new Contract(u.quoter, QUOTER, await evmProvider(r.fromChain));
  let best: { fee: number; out: bigint } | null = null;
  for (const fee of FEES) {
    try {
      const [out] = await quoter.quoteExactInputSingle.staticCall({ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0 });
      if (!best || out > best.out) best = { fee, out };
    } catch { /* no pool at this fee tier */ }
  }
  if (!best || best.out === 0n) throw new Error('No route for this pair or amount');

  const min = (best.out * BigInt(Math.round((1 - (r.slippage ?? 0.005)) * 10_000))) / 10_000n;
  const toEth = isNative(r.to);
  const swap = ROUTER.encodeFunctionData('exactInputSingle', [{
    tokenIn, tokenOut, fee: best.fee, recipient: toEth ? ADDRESS_THIS : r.toAddress, amountIn, amountOutMinimum: min, sqrtPriceLimitX96: 0,
  }]);
  const calls = toEth ? [swap, ROUTER.encodeFunctionData('unwrapWETH9', [min, r.toAddress])] : [swap];
  const deadline = Math.floor(Date.now() / 1000) + 20 * 60;
  return {
    tool: `Uniswap V3 · ${best.fee / 10_000}%`,
    estimate: { toAmount: best.out.toString(), toAmountMin: min.toString(), approvalAddress: isNative(r.from) ? undefined : u.router },
    transactionRequest: { to: u.router, data: ROUTER.encodeFunctionData('multicall', [deadline, calls]), value: isNative(r.from) ? amountIn.toString() : '0' },
  };
}

/** Wraps or unwraps the chain's coin 1:1, in LI.FI's shape so execution is shared. */
function wrapQuote(r: QuoteRequest): LifiQuote {
  const { wrapped, symbol } = WRAP_ONLY[r.fromChain.id];
  const isWrapped = (t: Token) => t.contract.toLowerCase() === wrapped.toLowerCase();
  const wrap = isNative(r.from) && isWrapped(r.to);
  if (!wrap && !(isWrapped(r.from) && isNative(r.to))) throw new Error(`${r.fromChain.name} has no swap pools: only ${r.fromChain.symbol} and ${symbol} can be exchanged`);
  const amount = parseUnits(r.amount, r.from.decimals);
  return {
    tool: wrap ? `${symbol} wrap` : `${symbol} unwrap`,
    estimate: { toAmount: amount.toString(), toAmountMin: amount.toString() },
    transactionRequest: { to: wrapped, data: wrap ? WETH.encodeFunctionData('deposit') : WETH.encodeFunctionData('withdraw', [amount]), value: wrap ? amount.toString() : '0' },
  };
}

/** PancakeSwap V2 quote on BSC Testnet, in LI.FI's shape so execution is shared. */
async function pancakeQuote(r: QuoteRequest): Promise<LifiQuote> {
  const p = PANCAKE[r.fromChain.id];
  const amountIn = parseUnits(r.amount, r.from.decimals);
  const fromNative = isNative(r.from), toNative = isNative(r.to);
  const tokenIn = fromNative ? p.weth : r.from.contract;
  const tokenOut = toNative ? p.weth : r.to.contract;

  // BNB <-> WBNB: wrap / unwrap, 1:1.
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
    return {
      tool: fromNative ? 'WBNB wrap' : 'WBNB unwrap',
      estimate: { toAmount: amountIn.toString(), toAmountMin: amountIn.toString() },
      transactionRequest: { to: p.weth, data: fromNative ? WETH.encodeFunctionData('deposit') : WETH.encodeFunctionData('withdraw', [amountIn]), value: fromNative ? amountIn.toString() : '0' },
    };
  }

  const router = new Contract(p.router, V2, await evmProvider(r.fromChain));
  const paths = [[tokenIn, tokenOut]];
  if (!fromNative && !toNative) paths.push([tokenIn, p.weth, tokenOut]); // token -> WBNB -> token
  let best: { path: string[]; out: bigint } | null = null;
  for (const path of paths) {
    try {
      const amounts: bigint[] = await router.getAmountsOut(amountIn, path);
      const out = amounts[amounts.length - 1];
      if (!best || out > best.out) best = { path, out };
    } catch { /* no pool for this path */ }
  }
  if (!best || best.out === 0n) throw new Error('No PancakeSwap pool for this pair on BSC Testnet');

  const min = (best.out * BigInt(Math.round((1 - (r.slippage ?? 0.005)) * 10_000))) / 10_000n;
  const deadline = Math.floor(Date.now() / 1000) + 20 * 60;
  const data = fromNative
    ? V2.encodeFunctionData('swapExactETHForTokens', [min, best.path, r.toAddress, deadline])
    : toNative
      ? V2.encodeFunctionData('swapExactTokensForETH', [amountIn, min, best.path, r.toAddress, deadline])
      : V2.encodeFunctionData('swapExactTokensForTokens', [amountIn, min, best.path, r.toAddress, deadline]);
  return {
    tool: best.path.length > 2 ? 'PancakeSwap V2 · via WBNB' : 'PancakeSwap V2',
    estimate: { toAmount: best.out.toString(), toAmountMin: min.toString(), approvalAddress: fromNative ? undefined : p.router },
    transactionRequest: { to: p.router, data, value: fromNative ? amountIn.toString() : '0' },
  };
}

export const lifiChain = (c: Chain) =>
  c.family === 'solana' ? 'SOL' : c.family === 'bitcoin' ? 'BTC' : c.family === 'tron' ? 'TRN' : String(c.chainId);

interface TronTxJson { txID: string; raw_data: unknown; raw_data_hex: string }

interface LifiQuote {
  tool: string;
  estimate: {
    toAmount: string; toAmountMin: string; approvalAddress?: string; executionDuration?: number;
    gasCosts?: { amountUSD?: string }[]; feeCosts?: { amountUSD?: string; included?: boolean }[];
  };
  transactionRequest: { to?: string; data: string; value?: string; gasLimit?: string; customData?: { tronTransaction?: TronTxJson } };
  /** What LI.FI says the route does; checked against our request before signing. */
  action?: { fromAmount?: string; fromAddress?: string; toAddress?: string };
  message?: string;
}

export interface SwapQuote {
  fromChain: Chain;
  toChain: Chain;
  from: Token;
  to: Token;
  amount: string;
  /** Expected and minimum received (after slippage), decimal. */
  toAmount: string;
  toAmountMin: string;
  /** DEX or bridge the route uses. */
  tool: string;
  /** Estimated seconds until the funds arrive (cross-chain). */
  duration?: number;
  /** Estimated network fee in USD, when LI.FI knows it. */
  gasUsd?: number;
  /** Raw quote kept for execution. */
  raw: LifiQuote;
  /** When the quote was fetched (ms). */
  fetchedAt: number;
  /** Where the bought tokens must arrive (this wallet's address on the destination chain). */
  toAddress: string;
}

export interface QuoteRequest {
  fromChain: Chain;
  toChain: Chain;
  /** This wallet's address on each chain. */
  fromAddress: string;
  toAddress: string;
  from: Token;
  to: Token;
  amount: string;
  slippage?: number;
  /** Route preference for LI.FI: best return (default) or quickest arrival. */
  order?: 'CHEAPEST' | 'FASTEST';
}

export async function getSwapQuote(r: QuoteRequest): Promise<SwapQuote> {
  const raw = UNISWAP[r.fromChain.id] ? await uniswapQuote(r) : PANCAKE[r.fromChain.id] ? await pancakeQuote(r) : WRAP_ONLY[r.fromChain.id] ? wrapQuote(r) : await lifiQuote(r);
  return {
    fromChain: r.fromChain, toChain: r.toChain, from: r.from, to: r.to, amount: r.amount, raw, tool: raw.tool, fetchedAt: Date.now(), toAddress: r.toAddress,
    duration: raw.estimate.executionDuration,
    gasUsd: raw.estimate.gasCosts?.length ? raw.estimate.gasCosts.reduce((s, g) => s + Number(g.amountUSD ?? 0), 0) : undefined,
    toAmount: formatUnits(BigInt(raw.estimate.toAmount), r.to.decimals),
    toAmountMin: formatUnits(BigInt(raw.estimate.toAmountMin), r.to.decimals),
  };
}

async function lifiQuote(r: QuoteRequest): Promise<LifiQuote> {
  const q = new URLSearchParams({
    fromChain: lifiChain(r.fromChain),
    toChain: lifiChain(r.toChain),
    fromToken: r.from.contract,
    toToken: r.to.contract,
    fromAmount: parseUnits(r.amount, r.from.decimals).toString(),
    fromAddress: r.fromAddress,
    toAddress: r.toAddress,
    slippage: String(r.slippage ?? 0.005),
    order: r.order ?? 'CHEAPEST',
  });
  const raw = await getJson<LifiQuote>(`${API}/quote?${q}`);
  if (!raw.transactionRequest) throw new Error(raw.message ?? 'No swap route for this pair');
  return raw;
}

const ERC20 = ['function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'];

/** Gives the route permission to spend the token being sold (exact amount, not unlimited). Returns true if it sent an approval. */
async function approveIfNeeded(seed: Uint8Array, q: SwapQuote): Promise<boolean> {
  const spender = q.raw.estimate.approvalAddress;
  if (isNative(q.from) || !spender) return false;
  const need = parseUnits(q.amount, q.from.decimals);
  const c = q.fromChain;
  if (c.family === 'tron') { await tronApprove(c, seed, q.from.contract, spender, need); return true; }
  if (c.family !== 'evm') return false; // Solana / Bitcoin routes need no approval.
  const signer = evmSigner(seed, c).connect(await evmProvider(c));
  const token = new Contract(q.from.contract, ERC20, signer);
  const current: bigint = await token.allowance(signer.address, spender);
  if (current >= need) return false;
  // Ethereum USDT rejects changing a non-zero allowance directly; reset it first.
  if (current > 0n) await (await token.approve(spender, 0n)).wait();
  await (await token.approve(spender, need)).wait();
  return true;
}

/**
 * Approves if needed, then asks `requote` for a fresh quote (approval can take a while and
 * prices move) and signs and broadcasts it. Returns the source-chain transaction hash and
 * the quote that was executed.
 */
/** LI.FI's router contract (same address on every EVM chain it supports). */
const LIFI_DIAMOND = '0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae';
/** Most native coin a token swap may attach (bridge messaging fees), in wei. */
const MAX_TOKEN_SWAP_VALUE = 10n ** 16n; // 0.01 ETH / BNB / POL ...

/**
 * Refuses to sign a LI.FI route that doesn't do what we asked: wrong amount, wrong receiver,
 * an unknown contract, or more native coin than the swap needs. Protects against a compromised
 * or spoofed quote API.
 */
function verifyLifi(q: SwapQuote) {
  if (isLocal(q.fromChain)) return; // built locally, not by LI.FI
  const { action, transactionRequest: tx, estimate } = q.raw;
  const fail = (why: string) => { throw new Error(`Swap blocked for your safety: ${why}. Get a new quote and try again.`); };
  const same = (a?: string, b?: string) => !!a && !!b && (q.toChain.family === 'evm' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const amount = parseUnits(q.amount, q.from.decimals);
  if (action?.fromAmount != null && BigInt(action.fromAmount) !== amount) fail('the route amount differs from what you entered');
  if (action?.toAddress && !same(action.toAddress, q.toAddress)) fail('the route sends the tokens to a different address');
  if (q.fromChain.family !== 'evm') return; // Bitcoin PSBT is checked separately; Solana/Tron carry signed payloads
  const to = tx.to?.toLowerCase();
  if (to !== LIFI_DIAMOND) fail('the transaction goes to an unknown contract');
  if (estimate.approvalAddress && estimate.approvalAddress.toLowerCase() !== LIFI_DIAMOND) fail('the approval is for an unknown contract');
  const value = BigInt(tx.value ?? 0);
  if (isNative(q.from) ? value > amount + amount / 100n : value > MAX_TOKEN_SWAP_VALUE) fail('the transaction spends more than the swap needs');
}

/** Shown before every cross-chain swap. */
export const bridgeRiskText = (q: SwapQuote) =>
  `This swap uses the bridge "${q.tool}", an outside service. If it is hacked, paused or runs out of funds, your coins can be delayed or lost, and the swap can't be cancelled after it is sent. You should get at least ${q.toAmountMin} ${q.to.symbol}. Try a small amount first.`;

/** A quote younger than this is signed as-is (no extra round-trip). */
export const QUOTE_FRESH_MS = 25_000;

export async function executeSwap(seed: Uint8Array, quote: SwapQuote, requote: () => Promise<SwapQuote>): Promise<{ hash: string; quote: SwapQuote }> {
  verifyLifi(quote); // before the approval too
  const approved = await approveIfNeeded(seed, quote);
  // Re-quote only when an approval took time or the quote is getting old; otherwise sign straight away.
  const q = approved || Date.now() - quote.fetchedAt > QUOTE_FRESH_MS ? await requote() : quote;
  verifyLifi(q);
  const c = q.fromChain;
  const tx = q.raw.transactionRequest;
  // Same swap, same id: a retry after a lost reply re-sends the first transaction, not a second swap.
  const id = ['swap', c.id, q.from.contract, q.toChain.id, q.to.contract, q.amount, q.toAddress].join('|');

  switch (c.family) {
    case 'solana':
      return { hash: await signAndSendRaw(c, seed, tx.data, id), quote: q };
    case 'bitcoin':
      if (!tx.to || !tx.value) throw new Error('Swap route is missing its deposit address');
      return { hash: await btcSignAndSendPsbt(c, seed, tx.data, tx.to, BigInt(tx.value), id), quote: q };
    case 'tron': {
      const t = tx.customData?.tronTransaction;
      if (!t || !tx.to) throw new Error('Swap route did not return a Tron transaction');
      const signed = { ...t, raw_data_hex: tx.data.replace(/^0x/, '') };
      return { hash: await tronSignAndSendRaw(c, seed, signed, tx.to, BigInt(tx.value ?? 0), id), quote: q };
    }
    default: {
      const sent = await evmSendOnce(c, seed, async () => ({
        to: tx.to,
        data: tx.data,
        value: tx.value ? BigInt(tx.value) : 0n,
        gasLimit: tx.gasLimit ? BigInt(tx.gasLimit) : undefined,
      }), id);
      return { hash: sent.hash, quote: q };
    }
  }
}

export type SwapState = 'pending' | 'done' | 'failed' | 'refunded';

export interface SwapStatus {
  state: SwapState;
  /** Destination-chain transaction once the funds arrive (cross-chain). */
  receivingHash?: string;
  message?: string;
}

/** Progress of a submitted swap, mainly for cross-chain routes that take minutes. */
export async function getSwapStatus(q: SwapQuote, hash: string): Promise<SwapStatus> {
  // Testnet (Uniswap / WETH) swaps aren't tracked by LI.FI: read the receipt from the chain.
  if (q.fromChain.testnet || isLocal(q.fromChain)) {
    const receipt = await (await evmProvider(q.fromChain)).getTransactionReceipt(hash);
    if (!receipt) return { state: 'pending', message: 'Waiting for the network to confirm' };
    return receipt.status === 1 ? { state: 'done' } : { state: 'failed', message: 'Transaction reverted on-chain' };
  }
  const p = new URLSearchParams({ txHash: hash, fromChain: lifiChain(q.fromChain), toChain: lifiChain(q.toChain), bridge: q.tool });
  const r = await getJson<{ status: string; substatus?: string; substatusMessage?: string; receiving?: { txHash?: string } }>(`${API}/status?${p}`);
  const state: SwapState =
    r.status === 'DONE' ? (r.substatus === 'REFUNDED' ? 'refunded' : 'done')
    : r.status === 'FAILED' ? 'failed'
    : 'pending';
  return { state, receivingHash: r.receiving?.txHash, message: r.substatusMessage };
}
