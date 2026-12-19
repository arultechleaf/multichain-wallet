import { sha256 } from '@noble/hashes/sha2.js';
import { createBase58check } from '@scure/base';
import { AbiCoder, HDNodeWallet, SigningKey, concat, formatUnits, getBytes, hexlify, parseUnits, toUtf8String } from 'ethers';
import type { Chain } from '../constants/chains';
import { refusal, sendOnce } from './broadcast';
import { postJson } from './http';
import { tronGet, tronHeaders, withNodes } from './nodes';
import type { ChainAdapter, ChainTx } from './types';

/** m/44'/195'/0'/0/0, same account as TronLink. A Tron address is 0x41 + the EVM-style 20 bytes, base58check. */
const PATH = "m/44'/195'/0'/0/0";
const b58check = createBase58check(sha256);
const API_KEY = process.env.NEXT_PUBLIC_TRONGRID_API_KEY;

const wallet = (seed: Uint8Array) => HDNodeWallet.fromSeed(seed).derivePath(PATH);
const fromHex41 = (hex: string) => b58check.encode(getBytes(hex.startsWith('0x') ? hex : `0x${hex}`));
const toHex41 = (addr: string) => hexlify(b58check.decode(addr)).slice(2);
const strip0x = (h: string) => (h.startsWith('0x') ? h.slice(2) : h);

const varint = (v: bigint) => {
  const out: number[] = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return hexlify(new Uint8Array(out)).slice(2);
};

const postTo = <T>(url: string, path: string, body: unknown) => postJson<T>(`${url}${path}`, body, tronHeaders(url, API_KEY));
const post = <T>(chain: Chain, path: string, body: unknown) => withNodes(chain, (url) => postTo<T>(url, path, body));

const getAccount = (chain: Chain, address: string) =>
  post<{ balance?: number; address?: string }>(chain, '/wallet/getaccount', { address, visible: true });

interface TronTx { txID: string; raw_data: unknown; raw_data_hex: string; Error?: string }

const ownerOf = (seed: Uint8Array) => b58check.encode(getBytes(concat(['0x41', wallet(seed).address])));

/** Broadcast replies that mean the node is busy, not that the transaction is bad. */
const TRON_BUSY = ['SERVER_BUSY', 'NO_CONNECTION', 'NOT_ENOUGH_EFFECTIVE_CONNECTION', 'BLOCK_UNSOLIDIFIED'];

/**
 * Checks the txID is the hash of the bytes being signed, signs, broadcasts. Returns the txID.
 * `key` identifies the payment, so retrying it can't pay twice (see sendOnce).
 */
const signAndBroadcast = (chain: Chain, seed: Uint8Array, key: string, build: () => Promise<TronTx>) => sendOnce({
  chain,
  key,
  sign: async () => {
    const tx = await build();
    if (hexlify(sha256(getBytes(`0x${tx.raw_data_hex}`))).slice(2) !== tx.txID.toLowerCase()) throw new Error('Transaction id mismatch');
    const signature = strip0x(new SigningKey(wallet(seed).privateKey).sign(`0x${tx.txID}`).serialized);
    return { raw: JSON.stringify({ ...tx, signature: [signature], visible: true }), hash: tx.txID };
  },
  submit: async (url, raw) => {
    const res = await postTo<{ result?: boolean; code?: string; message?: string }>(url, '/wallet/broadcasttransaction', JSON.parse(raw));
    if (res.result) return;
    if (res.code && TRON_BUSY.includes(res.code)) throw new Error(res.code);
    if (res.code === 'DUP_TRANSACTION_ERROR') throw refusal(res.code); // sendOnce counts this as sent
    let msg = res.code ?? 'Broadcast failed';
    try { if (res.message) msg = toUtf8String(`0x${res.message}`); } catch { /* message was not hex */ }
    throw refusal(msg);
  },
  seen: async (url, hash) => !!(await postTo<{ txID?: string }>(url, '/wallet/gettransactionbyid', { value: hash })).txID,
});

/** Waits until a transaction is in a block; throws if its contract call failed. */
async function waitForTx(chain: Chain, txID: string, timeoutMs = 90_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const info = await post<{ id?: string; receipt?: { result?: string } }>(chain, '/wallet/gettransactioninfobyid', { value: txID });
    if (info.id) {
      const r = info.receipt?.result;
      if (r && r !== 'SUCCESS') throw new Error(`Transaction failed: ${r}`);
      return;
    }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  throw new Error('Timed out waiting for the approval to confirm');
}

const addr20 = (a: string) => `0x${toHex41(a).slice(2)}`;

/**
 * Lets `spender` move exactly `amount` of a TRC-20 token (only if the current allowance is lower),
 * and waits for it to confirm so the swap that follows can use it.
 */
export async function tronApprove(chain: Chain, seed: Uint8Array, token: string, spender: string, amount: bigint) {
  const owner = ownerOf(seed);
  const coder = AbiCoder.defaultAbiCoder();
  const q = await post<{ constant_result?: string[] }>(chain, '/wallet/triggerconstantcontract', {
    owner_address: owner, contract_address: token, function_selector: 'allowance(address,address)',
    parameter: strip0x(coder.encode(['address', 'address'], [addr20(owner), addr20(spender)])), visible: true,
  });
  if (BigInt(`0x${q.constant_result?.[0] || '0'}`) >= amount) return;
  const parameter = strip0x(coder.encode(['address', 'uint256'], [addr20(spender), amount]));
  const res = await post<{ transaction?: TronTx; result?: { result?: boolean; message?: string } }>(chain, '/wallet/triggersmartcontract', {
    owner_address: owner, contract_address: token, function_selector: 'approve(address,uint256)', parameter, fee_limit: 100_000_000, visible: true,
  });
  const tx = res.transaction;
  if (!tx?.raw_data_hex) throw new Error('Could not build approval');
  // Node-built: must be from us, to the token, calling approve(spender, amount).
  const hex = tx.raw_data_hex.toLowerCase();
  if (!hex.includes(`0a15${toHex41(owner)}1215${toHex41(token)}`.toLowerCase()) || !hex.includes(`095ea7b3${parameter}`.toLowerCase())) {
    throw new Error('Node returned an approval that does not match');
  }
  await waitForTx(chain, await signAndBroadcast(chain, seed, tx.txID, async () => tx));
}

/**
 * Signs a swap transaction built elsewhere (LI.FI) after checking it is sent by this wallet to the
 * expected contract with the expected TRX value. Returns the txID.
 */
export async function tronSignAndSendRaw(chain: Chain, seed: Uint8Array, tx: TronTx, contract: string, callValue: bigint, idKey?: string) {
  const owner = ownerOf(seed);
  const hex = tx.raw_data_hex.toLowerCase();
  if (!hex.includes(`0a15${toHex41(owner)}1215${toHex41(contract)}`.toLowerCase())) throw new Error('Swap transaction is not for this wallet');
  // call_value is field 3 of TriggerSmartContract; absent when zero.
  if (callValue > 0n && !hex.includes(`18${varint(callValue)}`)) throw new Error('Swap transaction value does not match');
  return signAndBroadcast(chain, seed, idKey ?? tx.txID, async () => tx);
}
interface TronHistoryTx {
  txID: string;
  block_timestamp: number;
  ret?: { contractRet?: string }[];
  raw_data: { contract: { type: string; parameter: { value: { amount?: number; owner_address?: string; to_address?: string } } }[] };
}

export const tronAdapter: ChainAdapter = {
  deriveAddress: (seed) => b58check.encode(getBytes(concat(['0x41', wallet(seed).address]))),

  isValidAddress(a) {
    try {
      const b = b58check.decode(a);
      return b.length === 21 && b[0] === 0x41;
    } catch {
      return false;
    }
  },

  async balance(chain, address) {
    return formatUnits(BigInt((await getAccount(chain, address)).balance ?? 0), 6);
  },

  /** Free daily bandwidth usually covers a transfer; otherwise ~0.27 TRX is burned. New recipients cost 1 TRX to activate. */
  async estimateFee(chain, from, to) {
    const [net, dest] = await Promise.all([
      post<{ freeNetLimit?: number; freeNetUsed?: number; NetLimit?: number; NetUsed?: number }>(chain, '/wallet/getaccountnet', { address: from, visible: true }),
      getAccount(chain, to),
    ]);
    const bandwidth = (net.freeNetLimit ?? 0) - (net.freeNetUsed ?? 0) + (net.NetLimit ?? 0) - (net.NetUsed ?? 0);
    let fee = bandwidth >= 300 ? 0 : 0.27;
    if (!dest.address) fee += 1.1;
    return fee.toString();
  },

  async send(chain, seed, to, amount) {
    const w = wallet(seed);
    const from = b58check.encode(getBytes(concat(['0x41', w.address])));
    const sun = parseUnits(amount, 6);
    const hash = await signAndBroadcast(chain, seed, [chain.id, from, to, sun].join('|'), async () => {
      const tx = await post<TronTx>(chain, '/wallet/createtransaction', { owner_address: from, to_address: to, amount: Number(sun), visible: true });
      if (tx.Error || !tx.raw_data_hex) throw new Error(tx.Error ?? 'Could not build transaction');
      // The node built this tx: check the bytes we sign are exactly our transfer before signing.
      const expected = `0a15${toHex41(from)}1215${toHex41(to)}18${varint(sun)}`;
      if (!tx.raw_data_hex.toLowerCase().includes(expected.toLowerCase())) throw new Error('Node returned a transaction that does not match this transfer');
      return tx;
    });
    return { hash, from };
  },

  async history(chain, address) {
    const res = await tronGet<{ data: TronHistoryTx[] }>(chain, `/v1/accounts/${address}/transactions?limit=25`, API_KEY);
    return res.data
      .filter((t) => t.raw_data.contract[0]?.type === 'TransferContract')
      .map((t): ChainTx => {
        const v = t.raw_data.contract[0].parameter.value;
        const owner = v.owner_address ? fromHex41(v.owner_address) : '';
        const out = owner === address;
        const result = t.ret?.[0]?.contractRet;
        return {
          hash: t.txID,
          direction: out ? 'out' : 'in',
          amount: formatUnits(BigInt(v.amount ?? 0), 6),
          counterparty: out ? (v.to_address ? fromHex41(v.to_address) : '') : owner,
          timestamp: t.block_timestamp,
          status: !result || result === 'SUCCESS' ? 'confirmed' : 'failed',
        };
      });
  },
};
