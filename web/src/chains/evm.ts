import { HDNodeWallet, Interface, JsonRpcProvider, formatEther, formatUnits, isAddress, keccak256, parseEther, parseUnits, toQuantity } from 'ethers';
import type { TransactionRequest } from 'ethers';
import type { Chain } from '../constants/chains';
import { sendOnce } from './broadcast';
import { getJson, rpc } from './http';
import { customNode, isNodeFailure, markBad, nodeUrls, withNodes } from './nodes';
import { API_URL } from '../constants/config';
import type { ChainAdapter, ChainTx, FeeChoice, FeeSpeed } from './types';

export const EVM_PATH = "m/44'/60'/0'/0/0";
const ETHERSCAN_KEY = process.env.NEXT_PUBLIC_ETHERSCAN_API_KEY;

const providers = new Map<string, Promise<JsonRpcProvider>>();

/** Asks a node for its chain id; true only if it answers with the expected one. */
async function probe(url: string, chainId: number) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    const json = await res.json();
    return Number(json.result) === chainId;
  } catch {
    return false;
  }
}

const isNetworkError = (e: any) =>
  e?.code === 'NETWORK_ERROR' || e?.code === 'TIMEOUT' || e?.code === 'SERVER_ERROR' || /fetch failed|network request failed|SSL|handshake|timeout/i.test(String(e?.message));

/** Changes when the user sets or removes their own node, so the old connection isn't reused. */
const cacheKey = (chain: Chain) => `${chain.id}|${customNode(chain) ?? ''}`;

/** First reachable node of the chain (order: see nodes.ts); remembered until it fails. */
export function evmProvider(chain: Chain): Promise<JsonRpcProvider> {
  const key = cacheKey(chain);
  let p = providers.get(key);
  if (!p) {
    p = (async () => {
      const urls = nodeUrls(chain);
      for (const url of urls) {
        if (await probe(url, chain.chainId!)) return new JsonRpcProvider(url, chain.chainId, { staticNetwork: true });
        markBad(url);
      }
      throw new Error(`No ${chain.name} RPC reachable (tried ${urls.length}). Set a custom RPC URL in .env.`);
    })();
    providers.set(key, p);
    p.catch(() => providers.delete(key)); // Retry on the next call.
  }
  return p;
}

/**
 * Runs fn with the current provider. On a network error (e.g. an SSL handshake failure),
 * marks that RPC as bad and retries on the next one, so one flaky host doesn't fail the call.
 * Never broadcast inside fn: the retry would sign a second payment. Use evmSendOnce.
 */
async function withProvider<T>(chain: Chain, fn: (p: JsonRpcProvider) => Promise<T>): Promise<T> {
  const attempts = nodeUrls(chain).length;
  let lastErr: any;
  for (let i = 0; i < attempts; i++) {
    const p = await evmProvider(chain);
    try {
      return await fn(p);
    } catch (e: any) {
      if (!isNetworkError(e)) throw e;
      lastErr = e;
      markBad(p._getConnection().url);
      providers.delete(cacheKey(chain));
    }
  }
  throw lastErr;
}

const MULT: Record<FeeSpeed, number> = { slow: 0.9, avg: 1, fast: 1.3 };
const scale = (v: bigint, m: number) => (v * BigInt(Math.round(m * 100))) / 100n;

/** Gas price fields for a preset speed or a custom gwei rate (EIP-1559 where the chain supports it). */
async function feeParams(p: JsonRpcProvider, fee?: FeeChoice): Promise<{ maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint; gasPrice?: bigint }> {
  const d = await p.getFeeData();
  const custom = fee && 'custom' in fee ? parseUnits(String(fee.custom), 'gwei') : null;
  const m = fee && 'speed' in fee ? MULT[fee.speed] : 1;
  if (d.maxFeePerGas != null) {
    const maxFeePerGas = custom ?? scale(d.maxFeePerGas, m);
    const tip = scale(d.maxPriorityFeePerGas ?? 0n, m);
    return { maxFeePerGas, maxPriorityFeePerGas: tip < maxFeePerGas ? tip : maxFeePerGas };
  }
  return { gasPrice: custom ?? scale(d.gasPrice ?? 0n, m) };
}

/** SLIP-44 coin type 1 ("any testnet"): a separate account for EVM testnets when the setting is on. */
export const EVM_TEST_PATH = "m/44'/1'/0'/0/0";
let separateTestnet = false;
export const setSeparateTestnet = (on: boolean) => { separateTestnet = on; };
/** Signer for `chain`: testnets use EVM_TEST_PATH when "separate testnet address" is on. No chain = mainnet account. */
export const evmSigner = (seed: Uint8Array, chain?: Chain) =>
  HDNodeWallet.fromSeed(seed).derivePath(chain?.testnet && separateTestnet ? EVM_TEST_PATH : EVM_PATH);

/**
 * Signs a transaction once and broadcasts it with failover. `id` identifies the payment: calling
 * again with the same id after an unknown outcome re-sends the same signed transaction (same nonce).
 */
export async function evmSendOnce(chain: Chain, seed: Uint8Array, build: (p: JsonRpcProvider) => Promise<TransactionRequest>, id: string) {
  const wallet = evmSigner(seed, chain);
  const hash = await sendOnce({
    chain,
    key: `${chain.id}|${wallet.address}|${id}`,
    sign: () => withProvider(chain, async (p) => {
      const signer = wallet.connect(p);
      const raw = await signer.signTransaction(await signer.populateTransaction(await build(p)));
      return { raw, hash: keccak256(raw) };
    }),
    submit: (url, raw) => rpc(url, 'eth_sendRawTransaction', [raw]),
    seen: async (url, h) => !!(await rpc<unknown>(url, 'eth_getTransactionByHash', [h])),
  });
  return { hash, from: wallet.address };
}

/** OP Stack chains charge for publishing the transaction on Ethereum, on top of gas. */
const OP_STACK = ['optimism', 'base'];
const L1_ORACLE = '0x420000000000000000000000000000000000000F';
const L1_FEE = new Interface(['function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)']);
async function l1Fee(chain: Chain, p: JsonRpcProvider): Promise<bigint> {
  if (!OP_STACK.includes(chain.id)) return 0n;
  const out = await p.call({ to: L1_ORACLE, data: L1_FEE.encodeFunctionData('getL1FeeUpperBound', [120]) });
  return L1_FEE.decodeFunctionResult('getL1FeeUpperBound', out)[0] as bigint;
}

interface EtherscanTx { hash: string; from: string; to: string; value: string; timeStamp: string; isError: string }

const HISTORY_CACHE_MS = 15_000;
const HISTORY_FAILURE_CACHE_MS = 10_000;
const historyCache = new Map<string, { expiresAt: number; value: ChainTx[] | null }>();
const historyRequests = new Map<string, Promise<ChainTx[] | null>>();

export const evmAdapter: ChainAdapter = {
  deriveAddress: (seed, chain) => evmSigner(seed, chain).address,

  isValidAddress: (a) => isAddress(a),

  async balance(chain, address) {
    return withProvider(chain, async (p) => formatEther(await p.getBalance(address)));
  },

  estimateFee(chain, from, to, amount, fee) {
    return withProvider(chain, async (p) => {
      const [gas, params, l1] = await Promise.all([p.estimateGas({ from, to, value: parseEther(amount) }), feeParams(p, fee), l1Fee(chain, p)]);
      return formatEther(gas * (params.maxFeePerGas ?? params.gasPrice ?? 0n) + l1);
    });
  },

  feeOptions(chain) {
    return withProvider(chain, async (p) => {
      const base = await p.getFeeData();
      const price = base.maxFeePerGas ?? base.gasPrice ?? 0n;
      const eta = { slow: 'about 1 minute', avg: 'about 30 seconds', fast: 'about 15 seconds' } as const;
      return (['slow', 'avg', 'fast'] as const).map((speed) => ({
        speed,
        rate: Number(formatUnits(scale(price, MULT[speed]), 'gwei')),
        unit: 'gwei' as const,
        eta: eta[speed],
      }));
    });
  },

  send(chain, seed, to, amount, fee) {
    const value = parseEther(amount);
    return evmSendOnce(chain, seed, async (p) => ({ to, value, ...(await feeParams(p, fee)) }), `${to.toLowerCase()}|${value}`);
  },

  async simulate(chain, from, to, amount) {
    const warnings: string[] = [];
    try {
      const code = await withNodes(chain, (u) => rpc<string>(u, 'eth_getCode', [to, 'latest']));
      // 0xef0100... is a normal account with EIP-7702 delegation, not a contract.
      if (code && code !== '0x' && !code.startsWith('0xef0100')) {
        warnings.push('The recipient is a smart contract. Make sure it accepts direct transfers, or the coins can be stuck.');
      }
      await withNodes(chain, (u) => rpc<string>(u, 'eth_call', [{ from, to, value: toQuantity(parseEther(amount)) }, 'latest']));
      return { ran: true, warnings };
    } catch (e: any) {
      if (isNodeFailure(e)) return { ran: false, warnings };
      return { ran: true, warnings, problem: `This payment would fail: ${e.message}` };
    }
  },

  /**
   * Etherscan V2 when NEXT_PUBLIC_ETHERSCAN_API_KEY is set; otherwise (or if that fails) the free,
   * keyless Blockscout explorer for chains it covers. null -> the app falls back to backend records.
   */
  async history(chain, address) {
    if (!chain.chainId) return null;
    const key = `${chain.id}:${address.toLowerCase()}`;
    const cached = historyCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const pending = historyRequests.get(key);
    if (pending) return pending;

    const request = (async (): Promise<ChainTx[] | null> => {
      const query = `module=account&action=txlist&address=${address}&page=1&offset=25&sort=desc`;
      // 1) Backend: uses ETHERSCAN_API_KEY from backend/.env, so the key never ships in the app.
      try {
        const list = await getJson<ChainTx[]>(`${API_URL}/history/${chain.id}/${address}`);
        if (Array.isArray(list)) return list;
      } catch { /* backend down or no source: fall back below */ }

      // 2) Direct: Blockscout (keyless), or Etherscan if an app-side key is set.
      const urls: string[] = [];
      if (ETHERSCAN_KEY) urls.push(`https://api.etherscan.io/v2/api?chainid=${chain.chainId}&${query}&apikey=${ETHERSCAN_KEY}`);
      if (BLOCKSCOUT[chain.id]) urls.push(`https://${BLOCKSCOUT[chain.id]}/api?${query}`);

      for (const url of urls) {
        try {
          const res = await getJson<{ status: string; message: string; result: EtherscanTx[] | string | null }>(url);
          if (Array.isArray(res.result)) return toChainTxs(res.result, address);
          if (/no transactions found/i.test(res.message)) return [];
        } catch {
          // try the next source
        }
      }
      return null;
    })();
    historyRequests.set(key, request);
    try {
      const value = await request;
      historyCache.set(key, {
        value,
        expiresAt: Date.now() + (value === null ? HISTORY_FAILURE_CACHE_MS : HISTORY_CACHE_MS),
      });
      return value;
    } finally {
      historyRequests.delete(key);
    }
  },
};

/** Keyless Etherscan-compatible explorers (Blockscout). */
const BLOCKSCOUT: Record<string, string> = {
  ethereum: 'eth.blockscout.com',
  sepolia: 'eth-sepolia.blockscout.com',
  polygon: 'polygon.blockscout.com',
  arbitrum: 'arbitrum.blockscout.com',
  optimism: 'optimism.blockscout.com',
  base: 'base.blockscout.com',
};

function toChainTxs(list: EtherscanTx[], address: string): ChainTx[] {
  const me = address.toLowerCase();
  return list
    .filter((t) => t.value !== '0')
    .map((t): ChainTx => {
      const out = t.from.toLowerCase() === me;
      return {
        hash: t.hash,
        direction: out ? 'out' : 'in',
        amount: formatEther(t.value),
        counterparty: out ? t.to : t.from,
        timestamp: Number(t.timeStamp) * 1000,
        status: t.isError === '1' ? 'failed' : 'confirmed',
      };
    });
}
