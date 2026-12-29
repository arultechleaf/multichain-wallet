/** Pure approval decoding / calldata helpers. No network, no keys. */
export const APPROVAL_TOPIC = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
export const APPROVAL_FOR_ALL_TOPIC = '0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31';
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
export function isEvmAddress(v: unknown): v is string { return typeof v === 'string' && ADDRESS_RE.test(v); }
export function normalizeAddress(v: string): string {
  if (!isEvmAddress(v)) throw new Error(`Invalid EVM address: ${String(v)}`);
  return v.toLowerCase();
}
export function sameAddress(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && isEvmAddress(a) && isEvmAddress(b) && a.toLowerCase() === b.toLowerCase();
}
function topicAddress(topic: string): string | null {
  if (!/^0x[0-9a-fA-F]{64}$/.test(topic)) return null;
  const addr = '0x' + topic.slice(-40);
  return isEvmAddress(addr) ? addr.toLowerCase() : null;
}
export interface RawLog { address: string; topics: readonly string[]; data: string; blockNumber?: number }
export interface DecodedApproval { token: string; owner: string; spender: string; allowance: bigint }
export function decodeApprovalLog(log: RawLog): DecodedApproval | null {
  if (!isEvmAddress(log.address) || log.topics.length !== 3) return null;
  if (log.topics[0]?.toLowerCase() !== APPROVAL_TOPIC) return null;
  const owner = topicAddress(log.topics[1]); const spender = topicAddress(log.topics[2]);
  if (!owner || !spender || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) return null;
  return { token: log.address.toLowerCase(), owner, spender, allowance: BigInt(log.data) };
}
export interface DecodedApprovalForAll { token: string; owner: string; operator: string; approved: boolean }
export function decodeApprovalForAllLog(log: RawLog): DecodedApprovalForAll | null {
  if (!isEvmAddress(log.address) || log.topics.length !== 3) return null;
  if (log.topics[0]?.toLowerCase() !== APPROVAL_FOR_ALL_TOPIC) return null;
  const owner = topicAddress(log.topics[1]); const operator = topicAddress(log.topics[2]);
  if (!owner || !operator || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) return null;
  return { token: log.address.toLowerCase(), owner, operator, approved: BigInt(log.data) !== 0n };
}
function padAddress(addr: string): string { return normalizeAddress(addr).slice(2).padStart(64, '0'); }
/** approve(spender, 0) — sets ERC-20 allowance to exactly zero. */
export function encodeRevokeErc20(spender: string): string {
  return '0x095ea7b3' + padAddress(spender) + '0'.repeat(64);
}
/** setApprovalForAll(operator, false) — removes NFT operator approval. */
export function encodeRevokeNft(operator: string): string {
  return '0xa22cb465' + padAddress(operator) + '0'.repeat(64);
}
/** allowance(owner, spender) calldata for read-only verification. */
export function encodeAllowance(owner: string, spender: string): string {
  return '0xdd62ed3e' + padAddress(owner) + padAddress(spender);
}
/** isApprovedForAll(owner, operator) calldata for read-only verification. */
export function encodeIsApprovedForAll(owner: string, operator: string): string {
  return '0xe985e9c5' + padAddress(owner) + padAddress(operator);
}
export function isUnlimitedAllowance(v: bigint): boolean { return v >= (1n << 255n); }
export function formatAllowance(raw: bigint, decimals: number): string {
  if (isUnlimitedAllowance(raw)) return 'Unlimited';
  const d = Number.isInteger(decimals) && decimals >= 0 && decimals <= 36 ? decimals : 18;
  const s = raw.toString().padStart(d + 1, '0');
  const whole = d === 0 ? s : s.slice(0, -d);
  const frac = d === 0 ? '' : s.slice(-d).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}
export interface RevokeTarget { chainId: number; token: string; spender: string; account: string }
/** Exact validation before any signing. Throws with a plain-language reason. */
export function validateRevokeTarget(t: RevokeTarget, expectedChainId: number): RevokeTarget {
  if (!Number.isInteger(t.chainId) || t.chainId !== expectedChainId) throw new Error('Chain mismatch: this approval is not on the selected network. Nothing was signed.');
  const token = normalizeAddress(t.token); const spender = normalizeAddress(t.spender); const account = normalizeAddress(t.account);
  if (token === ZERO_ADDRESS) throw new Error('Invalid token contract address. Nothing was signed.');
  if (spender === ZERO_ADDRESS) throw new Error('Invalid spender address. Nothing was signed.');
  if (spender === account) throw new Error('Spender is your own account; refusing to sign.');
  if (token === spender) throw new Error('Token and spender are the same address; refusing to sign.');
  return { chainId: t.chainId, token, spender, account };
}
export function approvalKey(chainId: number, kind: string, token: string, spender: string): string {
  return `${chainId}:${kind}:${token.toLowerCase()}:${spender.toLowerCase()}`;
}
