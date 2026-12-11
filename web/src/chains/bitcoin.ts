import { HDKey } from '@scure/bip32';
import * as btc from '@scure/btc-signer';
import { formatUnits, parseUnits } from 'ethers';
import type { Chain } from '../constants/chains';
import { sendOnce } from './broadcast';
import { getJson, getText, postText } from './http';
import { withNodes } from './nodes';
import { BTC_TYPES, BtcAddressType, getBtcType } from './btcType';
import type { ChainAdapter, ChainTx, FeeChoice } from './types';

/**
 * Four address formats, each on its standard BIP path (coin type 1 on testnet):
 * Legacy P2PKH m/44' (1… / m,n…) · SegWit P2SH-P2WPKH m/49' (3… / 2…) ·
 * Native SegWit P2WPKH m/84' (bc1q / tb1q) · Taproot P2TR m/86' (bc1p / tb1p).
 */
const network = (c: Chain) => (c.testnet ? btc.TEST_NETWORK : btc.NETWORK);
const purpose = (t: BtcAddressType) => BTC_TYPES.find((x) => x.id === t)!.purpose;
const key = (seed: Uint8Array, c: Chain, t: BtcAddressType = getBtcType()) =>
  HDKey.fromMasterSeed(seed).derive(`m/${purpose(t)}'/${c.testnet ? 1 : 0}'/0'/0/0`);
const DUST = 546n;
const fromHex = (h: string) => Uint8Array.from(h.match(/.{2}/g) ?? [], (b) => parseInt(b, 16));

/** Payment (address + output script + spend info) for a public key in the given format. */
function payment(pub: Uint8Array, c: Chain, t: BtcAddressType) {
  const net = network(c);
  switch (t) {
    case 'legacy': return btc.p2pkh(pub, net);
    case 'segwit': return btc.p2sh(btc.p2wpkh(pub, net), net);
    case 'taproot': return btc.p2tr(pub.slice(1), undefined, net); // x-only internal key
    default: return btc.p2wpkh(pub, net);
  }
}

/**
 * Public key per derived address. Fee estimates only get the sender's address, but building the
 * transaction (P2SH redeem script, Taproot internal key) needs its public key. Public keys are not secret.
 */
const pubByAddress = new Map<string, Uint8Array>();

/** Address for a format; used by the address picker to show all four. */
export function btcAddressFor(seed: Uint8Array, c: Chain, t: BtcAddressType) {
  const pub = key(seed, c, t).publicKey!;
  const address = payment(pub, c, t).address!;
  pubByAddress.set(address, pub);
  return address;
}

interface Utxo { txid: string; vout: number; value: number }
interface AddrStats { funded_txo_sum: number; spent_txo_sum: number }
interface EsploraTx {
  txid: string;
  status: { confirmed: boolean; block_time?: number };
  vin: { prevout: { scriptpubkey_address?: string; value: number } | null }[];
  vout: { scriptpubkey_address?: string; value: number }[];
}

interface Recommended { fastestFee: number; halfHourFee: number; hourFee: number; economyFee: number; minimumFee: number }
/** mempool.space's fee endpoint, or the plain Esplora one (blocks to confirm -> sat/vB) on other nodes. */
const recommended = (chain: Chain) => withNodes(chain, async (url): Promise<Recommended> => {
  try {
    return await getJson<Recommended>(`${url}/v1/fees/recommended`);
  } catch {
    const e = await getJson<Record<string, number>>(`${url}/fee-estimates`);
    const at = (blocks: number) => Math.max(1, Math.ceil(e[blocks] ?? 1));
    return { fastestFee: at(1), halfHourFee: at(3), hourFee: at(6), economyFee: at(144), minimumFee: 1 };
  }
});
const api = <T>(chain: Chain, path: string) => withNodes(chain, (url) => getJson<T>(`${url}${path}`));

/** Broadcasts a finished transaction through the first node that takes it. */
const broadcast = (chain: Chain, key: string, sign: () => Promise<btc.Transaction>) => sendOnce({
  chain,
  key,
  sign: async () => { const tx = await sign(); return { raw: tx.hex, hash: tx.id }; },
  submit: (url, raw) => postText(`${url}/tx`, raw),
  seen: async (url, hash) => !!(await getJson<{ txid?: string }>(`${url}/tx/${hash}`)).txid,
});

/** sat/vB for each preset, from mempool.space. */
async function rates(chain: Chain) {
  const r = await recommended(chain);
  return { slow: r.economyFee || r.minimumFee || 1, avg: r.hourFee || 1, fast: r.fastestFee || 1 };
}

async function rateFor(chain: Chain, fee?: FeeChoice) {
  if (fee && 'custom' in fee) return fee.custom;
  return (await rates(chain))[fee?.speed ?? 'avg'];
}

/**
 * Picks UTXOs at the chosen fee rate. Returns an unsigned tx plus its fee in sats.
 * `pub` is the sender's public key; each format needs different spend data on its inputs.
 */
async function build(chain: Chain, pub: Uint8Array, to: string, amount: string, fee?: FeeChoice) {
  const sats = parseUnits(amount, 8);
  if (sats < DUST) throw new Error('Amount is below the 546 sat dust limit');
  const net = network(chain);
  const t = getBtcType();
  const pay = payment(pub, chain, t);
  const from = pay.address!;
  const [utxos, feeRate] = await Promise.all([api<Utxo[]>(chain, `/address/${from}/utxo`), rateFor(chain, fee)]);

  // Legacy inputs must carry the whole previous transaction.
  const prevTx = t === 'legacy'
    ? Object.fromEntries(await Promise.all(utxos.map(async (u) => [u.txid, fromHex((await withNodes(chain, (url) => getText(`${url}/tx/${u.txid}/hex`))).trim())] as const)))
    : {};

  // BIP125: 0xfffffffd marks the tx replaceable (RBF); 0xffffffff is final.
  const sequence = fee?.rbf ? 0xfffffffd : 0xffffffff;
  const inputs = utxos.map((u) => ({
    txid: u.txid,
    index: u.vout,
    sequence,
    ...(t === 'legacy'
      ? { nonWitnessUtxo: prevTx[u.txid] }
      : { witnessUtxo: { script: pay.script, amount: BigInt(u.value) } }),
    ...(t === 'segwit' ? { redeemScript: (pay as { redeemScript?: Uint8Array }).redeemScript } : {}),
    ...(t === 'taproot' ? { tapInternalKey: (pay as { tapInternalKey?: Uint8Array }).tapInternalKey } : {}),
  }));
  const sel = btc.selectUTXO(inputs, [{ address: to, amount: sats }], 'default', {
    changeAddress: from,
    feePerByte: BigInt(Math.max(1, Math.ceil(feeRate))),
    bip69: true,
    createTx: true,
    network: net,
  });
  if (!sel?.tx) throw new Error('Insufficient funds (amount + fee)');
  return { tx: sel.tx, fee: sel.fee as bigint };
}

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Strict DER ECDSA signature (BIP66) followed by a 1-byte sighash flag. */
function isDerWithFlag(sig: Uint8Array, flag = 0x01) {
  if (sig.length < 9 || sig.length > 73 || sig[0] !== 0x30 || sig[1] !== sig.length - 3) return false;
  if (sig[sig.length - 1] !== flag) return false;
  const rLen = sig[3];
  if (sig[2] !== 0x02 || rLen === 0 || 5 + rLen >= sig.length) return false;
  const sLen = sig[5 + rLen];
  if (sig[4 + rLen] !== 0x02 || sLen === 0 || 6 + rLen + sLen !== sig.length - 1) return false;
  return true;
}

/** Valid Taproot key-path signature: 64 bytes (SIGHASH_DEFAULT) or 65 with an explicit non-zero flag. */
const TAP_FLAGS = new Set([0x01, 0x02, 0x03, 0x81, 0x82, 0x83]);
const isTapSig = (sig: Uint8Array) => sig.length === 64 || (sig.length === 65 && TAP_FLAGS.has(sig[64]));

/** Reads the data pushes from a simple push-only scriptSig. */
function pushes(script: Uint8Array) {
  const out: Uint8Array[] = [];
  for (let i = 0; i < script.length;) {
    const n = script[i++];
    if (n < 1 || n > 75) throw new Error('Unexpected scriptSig');
    out.push(script.slice(i, i + n));
    i += n;
  }
  return out;
}

/**
 * Checks every finalized input before broadcast, so a malformed signature never leaves the wallet:
 * - Legacy P2PKH: scriptSig = <DER sig + 0x01> <33-byte pubkey> (ECDSA, legacy sighash).
 * - P2SH-P2WPKH / P2WPKH: witness = [DER sig + 0x01, 33-byte pubkey] (ECDSA, BIP143 double SHA-256).
 * - P2TR key path: witness = [64-byte Schnorr sig] for SIGHASH_DEFAULT (BIP340/341); a 65th byte
 *   is allowed only for 0x01–0x03 / 0x81–0x83 — a trailing 0x00 is consensus-invalid.
 */
function checkSignatures(tx: btc.Transaction, t: BtcAddressType) {
  for (let i = 0; i < tx.inputsLength; i++) {
    const inp = tx.getInput(i);
    const w = inp.finalScriptWitness;
    const bad = (why: string) => new Error(`Input ${i}: ${why}`);
    if (t === 'taproot') {
      if (!w || w.length !== 1 || !isTapSig(w[0])) throw bad('Taproot signature must be 64 bytes (65 only with a non-default sighash flag)');
    } else if (t === 'legacy') {
      const p = pushes(inp.finalScriptSig ?? new Uint8Array());
      if (p.length !== 2 || !isDerWithFlag(p[0]) || p[1].length !== 33) throw bad('legacy signature must be DER ECDSA + SIGHASH_ALL');
    } else {
      if (!w || w.length !== 2 || !isDerWithFlag(w[0]) || w[1].length !== 33) throw bad('SegWit signature must be DER ECDSA + SIGHASH_ALL');
    }
  }
}

/** This wallet's Bitcoin address in the selected format. */
export const btcOwnAddress = (seed: Uint8Array, chain: Chain) => payment(key(seed, chain).publicKey!, chain, getBtcType()).address!;

/**
 * Signs a PSBT built elsewhere (a swap route) and broadcasts it. Before signing it checks that every
 * input is this wallet's, that `payTo` (the route's deposit address) is paid, that outputs to others
 * (deposit + route fee) total exactly `amount` sats, that the rest is change back to us or a
 * zero-value OP_RETURN memo, and that the miner fee is sane.
 */
export async function btcSignAndSendPsbt(chain: Chain, seed: Uint8Array, psbtHex: string, payTo: string, amount: bigint, idKey?: string) {
  const t = getBtcType();
  if (t === 'legacy') throw new Error('Swaps need a SegWit or Taproot Bitcoin address. Change the Bitcoin address type and try again.');
  const k = key(seed, chain);
  const pay = payment(k.publicKey!, chain, t);
  const mine = toHex(pay.script);
  const net = network(chain);
  const tx = btc.Transaction.fromPSBT(fromHex(psbtHex.replace(/^0x/, '')), { allowUnknownOutputs: true });

  let inTotal = 0n;
  for (let i = 0; i < tx.inputsLength; i++) {
    const u = tx.getInput(i).witnessUtxo;
    if (!u || toHex(u.script) !== mine) throw new Error('Swap transaction spends coins that are not this wallet\'s');
    inTotal += u.amount;
    if (t === 'segwit') tx.updateInput(i, { redeemScript: (pay as { redeemScript?: Uint8Array }).redeemScript });
    if (t === 'taproot') tx.updateInput(i, { tapInternalKey: (pay as { tapInternalKey?: Uint8Array }).tapInternalKey });
  }
  let paid = 0n; // everything leaving the wallet: the deposit plus any route fee output
  let deposit = false;
  let outTotal = 0n;
  for (let i = 0; i < tx.outputsLength; i++) {
    const o = tx.getOutput(i);
    const script = o.script!;
    const value = o.amount ?? 0n;
    outTotal += value;
    if (toHex(script) === mine) continue; // change
    if (script[0] === 0x6a) { // OP_RETURN memo
      if (value !== 0n) throw new Error('Swap transaction burns coins in a memo');
      continue;
    }
    if (btc.Address(net).encode(btc.OutScript.decode(script)) === payTo) deposit = true;
    paid += value;
  }
  if (!deposit) throw new Error('Swap transaction does not pay the route\'s deposit address');
  if (paid !== amount) throw new Error('Swap transaction amount does not match the quote');
  const minerFee = inTotal - outTotal;
  if (minerFee < 0n || minerFee > 100_000n + amount / 20n) throw new Error('Swap transaction network fee is too high');

  tx.sign(k.privateKey!);
  tx.finalize();
  checkSignatures(tx, t);
  return broadcast(chain, idKey ?? tx.id, async () => tx);
}

export const bitcoinAdapter: ChainAdapter = {
  deriveAddress: (seed, chain) => btcAddressFor(seed, chain, getBtcType()),

  isValidAddress(a, chain) {
    try {
      btc.Address(network(chain)).decode(a);
      return true;
    } catch {
      return false;
    }
  },

  async balance(chain, address) {
    const s = await api<{ chain_stats: AddrStats; mempool_stats: AddrStats }>(chain, `/address/${address}`);
    const sats = s.chain_stats.funded_txo_sum - s.chain_stats.spent_txo_sum + s.mempool_stats.funded_txo_sum - s.mempool_stats.spent_txo_sum;
    return formatUnits(BigInt(sats), 8);
  },

  async estimateFee(chain, from, to, amount, fee) {
    const pub = pubByAddress.get(from);
    if (!pub) throw new Error('Address not loaded yet, try again');
    return formatUnits((await build(chain, pub, to, amount, fee)).fee, 8);
  },

  async feeOptions(chain) {
    const r = await rates(chain);
    return [
      { speed: 'slow', rate: r.slow, unit: 'sat/vB', eta: 'a few hours' },
      { speed: 'avg', rate: r.avg, unit: 'sat/vB', eta: 'about 1 hour' },
      { speed: 'fast', rate: r.fast, unit: 'sat/vB', eta: 'about 20 minutes' },
    ];
  },

  async send(chain, seed, to, amount, fee) {
    const k = key(seed, chain);
    const from = payment(k.publicKey!, chain, getBtcType()).address!;
    // Signature rules (handled by @scure/btc-signer, checked per type):
    // Legacy P2PKH / SegWit P2SH-P2WPKH / Native P2WPKH: ECDSA secp256k1, DER + 0x01 SIGHASH_ALL
    //   (SegWit v0 digest per BIP143, double SHA-256). Taproot P2TR key path: BIP340 Schnorr,
    //   SIGHASH_DEFAULT, BIP341 tagged digest, exactly 64 bytes (no flag byte, or it's consensus-invalid).
    const hash = await broadcast(chain, [chain.id, from, to, parseUnits(amount, 8)].join('|'), async () => {
      const { tx } = await build(chain, k.publicKey!, to, amount, fee);
      tx.sign(k.privateKey!);
      tx.finalize();
      checkSignatures(tx, getBtcType());
      return tx;
    });
    return { hash, from };
  },

  async history(chain, address) {
    const txs = await api<EsploraTx[]>(chain, `/address/${address}/txs`);
    return txs.map((t): ChainTx => {
      const received = t.vout.filter((o) => o.scriptpubkey_address === address).reduce((s, o) => s + o.value, 0);
      const spent = t.vin.filter((i) => i.prevout?.scriptpubkey_address === address).reduce((s, i) => s + (i.prevout?.value ?? 0), 0);
      const net = received - spent;
      const out = net < 0;
      const counterparty = out
        ? t.vout.find((o) => o.scriptpubkey_address && o.scriptpubkey_address !== address)?.scriptpubkey_address
        : t.vin.find((i) => i.prevout?.scriptpubkey_address)?.prevout?.scriptpubkey_address;
      return {
        hash: t.txid,
        direction: out ? 'out' : 'in',
        amount: formatUnits(BigInt(Math.abs(net)), 8),
        counterparty: counterparty ?? '',
        timestamp: t.status.block_time ? t.status.block_time * 1000 : null,
        status: t.status.confirmed ? 'confirmed' : 'pending',
      };
    });
  },
};
