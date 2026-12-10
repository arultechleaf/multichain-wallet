import { ed25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { base58, base64 } from '@scure/base';
import { concat, formatUnits, getBytes, parseUnits, toUtf8Bytes } from 'ethers';
import { rpc } from './http';
import type { Chain } from '../constants/chains';
import { SOL_TYPES, SolAddressType, getSolType } from './solType';
import type { ChainAdapter, ChainTx } from './types';

/**
 * SLIP-10 ed25519. Path depends on the chosen style:
 * Phantom / Solflare m/44'/501'/0'/0' (default) · Trust Wallet / Ledger m/44'/501'/0'.
 */
function privateKey(seed: Uint8Array, t: SolAddressType = getSolType()): Uint8Array {
  let I = hmac(sha512, toUtf8Bytes('ed25519 seed'), seed);
  for (const index of SOL_TYPES.find((x) => x.id === t)!.path) {
    const data = new Uint8Array(37);
    data.set(I.slice(0, 32), 1);
    const n = (index | 0x80000000) >>> 0;
    data.set([n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff], 33);
    I = hmac(sha512, I.slice(32), data);
  }
  return I.slice(0, 32);
}

/** SOL address for a path style; used by the address picker to show both. */
export const solAddressFor = (seed: Uint8Array, t: SolAddressType) => base58.encode(ed25519.getPublicKey(privateKey(seed, t)));

const u64le = (v: bigint) => {
  const b = new Uint8Array(8);
  for (let i = 0; i < 8; i++) b[i] = Number((v >> BigInt(8 * i)) & 0xffn);
  return b;
};

/** JSON-RPC on the main URL, then each backup: public Solana RPCs often rate-limit (HTTP 429) phones. */
async function call<T>(chain: Chain, method: string, params: unknown[]): Promise<T> {
  const urls = [chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])];
  let last: unknown;
  for (const url of urls) {
    try {
      return await rpc<T>(url, method, params);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Runs `fn` over items a few at a time, so history doesn't fire 15 requests at once. */
async function inBatches<A, B>(items: A[], size: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

const LAMPORTS_FEE = 5000n; // Base fee per signature; this wallet adds no priority fee.

/** Legacy message for one SystemProgram.transfer: accounts [from (signer, writable), to (writable), system program]. */
function transferMessage(from: Uint8Array, to: Uint8Array, lamports: bigint, blockhash: string) {
  const data = concat([new Uint8Array([2, 0, 0, 0]), u64le(lamports)]); // instruction 2 = Transfer
  return getBytes(concat([
    new Uint8Array([1, 0, 1]), // header: 1 signer, 0 readonly signed, 1 readonly unsigned
    new Uint8Array([3]), from, to, new Uint8Array(32),
    base58.decode(blockhash),
    new Uint8Array([1, 2, 2, 0, 1, 12]), // 1 instruction: program 2, accounts [0,1], 12 data bytes
    data,
  ]));
}

/**
 * Signs a serialized transaction built elsewhere (e.g. a swap route) where this wallet is the
 * fee payer (signer 0), then broadcasts it. Returns the signature.
 */
export async function signAndSendRaw(chain: Chain, seed: Uint8Array, txBase64: string) {
  const priv = privateKey(seed);
  const tx = base64.decode(txBase64);
  const n = tx[0];
  if (n === 0 || n > 127) throw new Error('Unexpected transaction format');
  const message = tx.slice(1 + 64 * n);
  // Signer 0 is the first account key: after the optional version byte and the 3-byte header + key count.
  const off = (message[0] & 0x80 ? 1 : 0) + 4;
  if (base58.encode(message.slice(off, off + 32)) !== base58.encode(ed25519.getPublicKey(priv))) {
    throw new Error('Swap transaction is not for this wallet');
  }
  tx.set(ed25519.sign(message, priv), 1);
  return call<string>(chain, 'sendTransaction', [base64.encode(tx), { encoding: 'base64', preflightCommitment: 'confirmed' }]);
}

interface SigInfo { signature: string; blockTime: number | null; err: unknown; confirmationStatus?: string }
interface ParsedTx {
  meta: { err: unknown; preBalances: number[]; postBalances: number[] } | null;
  transaction: { message: { accountKeys: { pubkey: string }[] } };
}

export const solanaAdapter: ChainAdapter = {
  deriveAddress: (seed) => base58.encode(ed25519.getPublicKey(privateKey(seed))),

  isValidAddress(a) {
    try {
      return base58.decode(a).length === 32;
    } catch {
      return false;
    }
  },

  async balance(chain, address) {
    const r = await call<{ value: number }>(chain, 'getBalance', [address, { commitment: 'confirmed' }]);
    return formatUnits(BigInt(r.value), 9);
  },

  async estimateFee() {
    return formatUnits(LAMPORTS_FEE, 9);
  },

  async send(chain, seed, to, amount) {
    const priv = privateKey(seed);
    const from = ed25519.getPublicKey(priv);
    const toKey = base58.decode(to);
    if (base58.encode(from) === to) throw new Error('Cannot send to your own address');
    const { value } = await call<{ value: { blockhash: string } }>(chain, 'getLatestBlockhash', [{ commitment: 'finalized' }]);
    const message = transferMessage(from, toKey, parseUnits(amount, 9), value.blockhash);
    const signature = ed25519.sign(message, priv);
    const tx = getBytes(concat([new Uint8Array([1]), signature, message]));
    const hash = await call<string>(chain, 'sendTransaction', [base64.encode(tx), { encoding: 'base64', preflightCommitment: 'confirmed' }]);
    return { hash, from: base58.encode(from) };
  },

  async history(chain, address) {
    const sigs = await call<SigInfo[]>(chain, 'getSignaturesForAddress', [address, { limit: 12 }]);
    const txs = await inBatches(sigs, 4, (s) =>
        call<ParsedTx | null>(chain, 'getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]).catch(() => null),
    );
    const out: ChainTx[] = [];
    sigs.forEach((s, i) => {
      const tx = txs[i];
      const keys = tx?.transaction.message.accountKeys.map((k) => k.pubkey) ?? [];
      const me = keys.indexOf(address);
      if (!tx?.meta || me < 0) return;
      const delta = (tx.meta.postBalances[me] ?? 0) - (tx.meta.preBalances[me] ?? 0);
      if (delta === 0) return; // Not a SOL transfer (e.g. token-only activity)
      const other = keys.findIndex((_, j) => j !== me && Math.sign((tx.meta!.postBalances[j] ?? 0) - (tx.meta!.preBalances[j] ?? 0)) === -Math.sign(delta));
      out.push({
        hash: s.signature,
        direction: delta > 0 ? 'in' : 'out',
        amount: formatUnits(BigInt(Math.abs(delta)), 9),
        counterparty: other >= 0 ? keys[other] : '',
        timestamp: s.blockTime ? s.blockTime * 1000 : null,
        status: s.err ? 'failed' : s.confirmationStatus === 'processed' ? 'pending' : 'confirmed',
      });
    });
    return out;
  },
};
