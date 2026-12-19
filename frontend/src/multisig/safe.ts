import { AbiCoder, Interface, decodeBase64, encodeBase64, toUtf8Bytes, toUtf8String, TypedDataEncoder, getAddress, isAddress, parseEther, recoverAddress, zeroPadValue } from 'ethers';
import type { Chain } from '../constants/chains';
import { evmProvider, evmSendOnce, evmSigner } from '../chains/evm';

/**
 * M-of-N multisig on EVM chains through Safe v1.4.1 (the audited contract behind Safe{Wallet}).
 * The same contract addresses exist on Ethereum, Polygon, BNB, Avalanche, Arbitrum, Optimism, Base
 * and their testnets; `assertSafeDeployed` checks the chain before anything is sent.
 *
 * Owners approve a transaction either off-chain (an EIP-712 signature, shared by QR code, text or
 * the backend) or on-chain (approveHash). Once `threshold` owners approved, anyone can execute it.
 */
export const SAFE_ADDRESSES = {
  singleton: '0x41675C099F32341bf84BFc5382aF534df5C7461a',
  singletonL2: '0x29fcB43b46531BcA003ddC8FCB67FFE91900C762',
  proxyFactory: '0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67',
  fallbackHandler: '0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99',
} as const;

const ZERO = '0x0000000000000000000000000000000000000000';

const SAFE = new Interface([
  'function setup(address[] owners,uint256 threshold,address to,bytes data,address fallbackHandler,address paymentToken,uint256 payment,address paymentReceiver)',
  'function getOwners() view returns (address[])',
  'function getThreshold() view returns (uint256)',
  'function nonce() view returns (uint256)',
  'function VERSION() view returns (string)',
  'function approvedHashes(address owner, bytes32 hash) view returns (uint256)',
  'function approveHash(bytes32 hash)',
  'function getTransactionHash(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce) view returns (bytes32)',
  'function execTransaction(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,bytes signatures) payable returns (bool)',
  'function addOwnerWithThreshold(address owner, uint256 threshold)',
  'function removeOwner(address prevOwner, address owner, uint256 threshold)',
  'function changeThreshold(uint256 threshold)',
]);
const FACTORY = new Interface([
  'function createProxyWithNonce(address singleton, bytes initializer, uint256 saltNonce) returns (address proxy)',
  'event ProxyCreation(address indexed proxy, address singleton)',
]);

/** The fields owners sign. Gas refund fields are always zero: the executor pays gas. */
export interface SafeTx {
  to: string;
  /** Wei, as a decimal string. */
  value: string;
  data: string;
  /** 0 = call. Delegate calls (1) are refused: they can take over the Safe. */
  operation: 0;
  nonce: number;
}

/** A transaction waiting for approvals, as stored on this device and shared with co-owners. */
export interface Proposal {
  /** Chain id from constants/chains (e.g. 'amoy'). */
  chain: string;
  safe: string;
  tx: SafeTx;
  /** Safe transaction hash (what owners approve). */
  hash: string;
  /** Owner address -> 65-byte signature. */
  sigs: Record<string, string>;
  /** Short human description, e.g. "Send 0.1 POL to 0x12…". */
  note: string;
  createdAt: number;
  executedHash?: string;
}

export interface SafeInfo {
  address: string;
  owners: string[];
  threshold: number;
  nonce: number;
  version: string;
}

const call = async (chain: Chain, to: string, iface: Interface, fn: string, args: unknown[] = []) => {
  const p = await evmProvider(chain);
  const out = await p.call({ to, data: iface.encodeFunctionData(fn, args) });
  return iface.decodeFunctionResult(fn, out);
};

/** Throws unless the Safe contracts are on this chain (they are on all chains the app lists). */
export async function assertSafeDeployed(chain: Chain) {
  if (chain.family !== 'evm') throw new Error('Safe multisig is for EVM chains. Use the Bitcoin or Solana multisig there.');
  const p = await evmProvider(chain);
  const [f, s] = await Promise.all([p.getCode(SAFE_ADDRESSES.proxyFactory), p.getCode(singletonFor(chain))]);
  if (f === '0x' || s === '0x') throw new Error(`Safe contracts are not deployed on ${chain.name}.`);
}

/** SafeL2 emits an event for every transaction, which indexers on L2s and testnets rely on. */
const singletonFor = (chain: Chain) => (chain.chainId === 1 ? SAFE_ADDRESSES.singleton : SAFE_ADDRESSES.singletonL2);

export function checkOwners(owners: string[], threshold: number): string[] {
  const list = owners.map((o) => o.trim()).filter(Boolean);
  if (list.length < 2) throw new Error('Add at least 2 owners');
  for (const o of list) if (!isAddress(o)) throw new Error(`Not an EVM address: ${o}`);
  const norm = list.map((o) => getAddress(o));
  if (new Set(norm).size !== norm.length) throw new Error('Each owner can be added once');
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > norm.length) throw new Error(`Approvals needed must be 1 to ${norm.length}`);
  return norm;
}

/** Deploys a new Safe owned by `owners` and returns its address. The creator pays gas. */
export async function createSafe(chain: Chain, seed: Uint8Array, owners: string[], threshold: number) {
  const list = checkOwners(owners, threshold);
  await assertSafeDeployed(chain);
  const initializer = SAFE.encodeFunctionData('setup', [list, threshold, ZERO, '0x', SAFE_ADDRESSES.fallbackHandler, ZERO, 0, ZERO]);
  const salt = BigInt(Date.now());
  const data = FACTORY.encodeFunctionData('createProxyWithNonce', [singletonFor(chain), initializer, salt]);
  const { hash } = await evmSendOnce(chain, seed, async () => ({ to: SAFE_ADDRESSES.proxyFactory, data }), `safe-create|${salt}`);
  const p = await evmProvider(chain);
  const receipt = await p.waitForTransaction(hash, 1, 180_000);
  if (!receipt || receipt.status !== 1) throw new Error(`Creating the Safe failed (tx ${hash})`);
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== SAFE_ADDRESSES.proxyFactory.toLowerCase()) continue;
    const ev = FACTORY.parseLog(log);
    if (ev?.name === 'ProxyCreation') return { address: getAddress(ev.args.proxy), hash };
  }
  throw new Error(`Safe created but its address was not found in tx ${hash}`);
}

export async function safeInfo(chain: Chain, address: string): Promise<SafeInfo> {
  if (!isAddress(address)) throw new Error('Not an EVM address');
  const a = getAddress(address);
  const p = await evmProvider(chain);
  if ((await p.getCode(a)) === '0x') throw new Error(`No contract at this address on ${chain.name}`);
  try {
    const [[owners], [threshold], [nonce], [version]] = await Promise.all([
      call(chain, a, SAFE, 'getOwners'),
      call(chain, a, SAFE, 'getThreshold'),
      call(chain, a, SAFE, 'nonce'),
      call(chain, a, SAFE, 'VERSION'),
    ]);
    return { address: a, owners: [...owners].map((o: string) => getAddress(o)), threshold: Number(threshold), nonce: Number(nonce), version };
  } catch {
    throw new Error('This contract is not a Safe');
  }
}

const TYPES = {
  SafeTx: [
    { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' },
    { name: 'operation', type: 'uint8' }, { name: 'safeTxGas', type: 'uint256' }, { name: 'baseGas', type: 'uint256' },
    { name: 'gasPrice', type: 'uint256' }, { name: 'gasToken', type: 'address' }, { name: 'refundReceiver', type: 'address' },
    { name: 'nonce', type: 'uint256' },
  ],
};
const domain = (chain: Chain, safe: string) => ({ chainId: chain.chainId!, verifyingContract: safe });
const message = (tx: SafeTx) => ({ ...tx, safeTxGas: 0, baseGas: 0, gasPrice: 0, gasToken: ZERO, refundReceiver: ZERO });
const txArgs = (tx: SafeTx) => [tx.to, tx.value, tx.data, tx.operation, 0, 0, 0, ZERO, ZERO];

/** Hash computed locally, then checked against the Safe itself so a mismatch never gets signed. */
export async function safeTxHash(chain: Chain, safe: string, tx: SafeTx) {
  const local = TypedDataEncoder.hash(domain(chain, safe), TYPES, message(tx));
  const [onChain] = await call(chain, safe, SAFE, 'getTransactionHash', [...txArgs(tx), tx.nonce]);
  if (onChain !== local) throw new Error('The Safe computed a different transaction hash. Not signing.');
  return local;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** A coin transfer out of the Safe, at the Safe's next nonce (or after the pending ones). */
export async function proposeTransfer(chain: Chain, safe: string, to: string, amount: string, nonce: number): Promise<Proposal> {
  if (!isAddress(to)) throw new Error('Not an EVM address');
  const tx: SafeTx = { to: getAddress(to), value: parseEther(amount).toString(), data: '0x', operation: 0, nonce };
  return { chain: chain.id, safe, tx, hash: await safeTxHash(chain, safe, tx), sigs: {}, note: `Send ${amount} ${chain.symbol} to ${short(tx.to)}`, createdAt: Date.now() };
}

/** Change owners or threshold: these go through the same M-of-N approval as payments. */
export async function proposeOwnerChange(chain: Chain, info: SafeInfo, change: { add?: string; remove?: string; threshold: number }, nonce: number): Promise<Proposal> {
  let data: string;
  let note: string;
  if (change.add) {
    if (!isAddress(change.add)) throw new Error('Not an EVM address');
    data = SAFE.encodeFunctionData('addOwnerWithThreshold', [getAddress(change.add), change.threshold]);
    note = `Add owner ${short(change.add)}, ${change.threshold} of ${info.owners.length + 1}`;
  } else if (change.remove) {
    const i = info.owners.findIndex((o) => o.toLowerCase() === change.remove!.toLowerCase());
    if (i < 0) throw new Error('Not an owner');
    // Owners are a linked list; the head's previous entry is the sentinel 0x…01.
    const prev = i === 0 ? '0x0000000000000000000000000000000000000001' : info.owners[i - 1];
    data = SAFE.encodeFunctionData('removeOwner', [prev, info.owners[i], change.threshold]);
    note = `Remove owner ${short(info.owners[i])}, ${change.threshold} of ${info.owners.length - 1}`;
  } else {
    data = SAFE.encodeFunctionData('changeThreshold', [change.threshold]);
    note = `Change to ${change.threshold} of ${info.owners.length}`;
  }
  const tx: SafeTx = { to: info.address, value: '0', data, operation: 0, nonce };
  return { chain: chain.id, safe: info.address, tx, hash: await safeTxHash(chain, info.address, tx), sigs: {}, note, createdAt: Date.now() };
}

/** Off-chain approval: signs the Safe transaction with this wallet's EVM key. No gas. */
export async function signProposal(chain: Chain, seed: Uint8Array, p: Proposal): Promise<Proposal> {
  const wallet = evmSigner(seed);
  const hash = await safeTxHash(chain, p.safe, p.tx);
  if (hash !== p.hash) throw new Error('This proposal does not match its hash. Do not sign it.');
  const sig = await wallet.signTypedData(domain(chain, p.safe), TYPES, message(p.tx));
  return { ...p, sigs: { ...p.sigs, [wallet.address]: sig } };
}

/** On-chain approval (approveHash). Costs gas, but co-owners see it without exchanging anything. */
export async function approveOnChain(chain: Chain, seed: Uint8Array, p: Proposal) {
  const data = SAFE.encodeFunctionData('approveHash', [p.hash]);
  return evmSendOnce(chain, seed, async () => ({ to: p.safe, data }), `safe-approve|${p.safe}|${p.hash}`);
}

/** Owners whose approval counts: valid signatures from current owners plus on-chain approvals. */
export async function approvals(chain: Chain, info: SafeInfo, p: Proposal) {
  const owners = new Set(info.owners.map((o) => o.toLowerCase()));
  const signed = new Map<string, string>();
  for (const [owner, sig] of Object.entries(p.sigs)) {
    try {
      const who = recoverAddress(p.hash, sig).toLowerCase();
      if (who === owner.toLowerCase() && owners.has(who)) signed.set(who, sig);
    } catch { /* malformed signature: ignore it */ }
  }
  const onChain = new Set<string>();
  await Promise.all(info.owners.map(async (o) => {
    if (signed.has(o.toLowerCase())) return;
    const [n] = await call(chain, info.address, SAFE, 'approvedHashes', [o, p.hash]);
    if (n !== 0n) onChain.add(o.toLowerCase());
  }));
  return { signed, onChain, count: signed.size + onChain.size };
}

/** Executes once enough owners approved. The executor (any account) pays gas. */
export async function executeProposal(chain: Chain, seed: Uint8Array, info: SafeInfo, p: Proposal) {
  if (p.tx.nonce !== info.nonce) throw new Error(p.tx.nonce < info.nonce ? 'Already executed or replaced' : `Execute the earlier transactions first (next is #${info.nonce})`);
  const me = evmSigner(seed).address.toLowerCase();
  const { signed, onChain } = await approvals(chain, info, p);
  const parts = new Map<string, string>(signed);
  // On-chain approvals, and the executing owner itself, use the "approved hash" form: r = owner, s = 0, v = 1.
  const approved = (owner: string) => zeroPadValue(owner, 32) + '0'.repeat(64) + '01';
  for (const o of onChain) parts.set(o, approved(o));
  if (parts.size < info.threshold && info.owners.some((o) => o.toLowerCase() === me) && !parts.has(me)) parts.set(me, approved(me));
  if (parts.size < info.threshold) throw new Error(`${parts.size} of ${info.threshold} approvals`);
  // The Safe requires signatures sorted by owner address, and only the first `threshold` are read.
  const signatures = '0x' + [...parts.entries()].sort(([a], [b]) => (BigInt(a) < BigInt(b) ? -1 : 1)).slice(0, info.threshold).map(([, s]) => s.replace(/^0x/, '')).join('');
  const data = SAFE.encodeFunctionData('execTransaction', [...txArgs(p.tx), signatures]);
  return evmSendOnce(chain, seed, async () => ({ to: p.safe, data }), `safe-exec|${p.safe}|${p.hash}`);
}

/* ---------- Sharing between co-owners (QR code, copied text, file, backend) ---------- */

const PREFIX = 'safetx:';
const abi = AbiCoder.defaultAbiCoder();

/** One line of text with the proposal and its signatures; fits a QR code for transfers. */
export function encodeProposal(p: Proposal): string {
  const { chain, safe, tx, hash, sigs, note, createdAt } = p;
  const json = JSON.stringify({ v: 1, chain, safe, tx, hash, sigs, note, createdAt });
  return PREFIX + encodeBase64(toUtf8Bytes(json));
}

/** Reads a shared proposal. Its hash is re-checked against the Safe before anyone signs it. */
export function decodeProposal(text: string): Proposal {
  const t = text.trim();
  if (!t.startsWith(PREFIX)) throw new Error('Not a multisig proposal');
  let o: any;
  try { o = JSON.parse(toUtf8String(decodeBase64(t.slice(PREFIX.length)))); } catch { throw new Error('The proposal text is damaged'); }
  if (o?.v !== 1 || !isAddress(o.safe) || !o.tx || o.tx.operation !== 0 || !isAddress(o.tx.to)) throw new Error('Unsupported proposal');
  abi.encode(['uint256', 'bytes', 'uint256'], [o.tx.value, o.tx.data, o.tx.nonce]); // throws on bad values
  return { chain: String(o.chain), safe: getAddress(o.safe), tx: { to: getAddress(o.tx.to), value: String(o.tx.value), data: String(o.tx.data), operation: 0, nonce: Number(o.tx.nonce) }, hash: String(o.hash), sigs: o.sigs ?? {}, note: String(o.note ?? '').slice(0, 120), createdAt: Number(o.createdAt) || Date.now() };
}

/** Invite code: lets each owner add the same Safe to their own wallet app. Holds no keys. */
const INVITE = 'safewallet:';
export const encodeInvite = (chain: string, address: string, name: string) =>
  INVITE + encodeBase64(toUtf8Bytes(JSON.stringify({ v: 1, chain, address, name })));

export function decodeInvite(text: string): { chain: string; address: string; name: string } {
  const t = text.trim();
  if (!t.startsWith(INVITE)) throw new Error('Not a multisig invite code');
  let o: any;
  try { o = JSON.parse(toUtf8String(decodeBase64(t.slice(INVITE.length)))); } catch { throw new Error('The invite code is damaged'); }
  if (o?.v !== 1 || !isAddress(o.address) || typeof o.chain !== 'string') throw new Error('Unsupported invite code');
  return { chain: o.chain, address: getAddress(o.address), name: String(o.name ?? 'Multisig').slice(0, 40) };
}

/** Joins signatures collected by different owners for the same transaction. */
export function mergeProposals(a: Proposal, b: Proposal): Proposal {
  if (a.hash !== b.hash || a.safe !== b.safe) throw new Error('These are different transactions');
  return { ...a, sigs: { ...a.sigs, ...b.sigs }, executedHash: a.executedHash ?? b.executedHash };
}
