import { AbiCoder, getAddress } from 'ethers';
import { CHAINS, type Chain } from '@/constants/chains';
const evmChains = () => CHAINS.filter((c) => c.family === 'evm' && c.chainId != null);
import { evmProvider, evmSendOnce, evmSigner } from '@/chains/evm';
import { TOKENS } from '@/chains/tokens';
import { vault } from './vault';
import { walletService } from './wallet.service';
import {
  APPROVAL_FOR_ALL_TOPIC, APPROVAL_TOPIC, approvalKey, decodeApprovalForAllLog, decodeApprovalLog,
  encodeAllowance, encodeIsApprovedForAll, encodeRevokeErc20, encodeRevokeNft,
  formatAllowance, isUnlimitedAllowance, normalizeAddress, sameAddress, validateRevokeTarget,
} from './approvals-core';

export type ApprovalKind = 'erc20' | 'nft';
export interface ApprovalItem {
  id: string; kind: ApprovalKind; chainKey: string; chainId: number; chainName: string;
  nativeSymbol: string; testnet: boolean; token: string; tokenSymbol: string; tokenName: string;
  decimals: number; spender: string; allowanceRaw: string; allowanceLabel: string;
  unlimited: boolean; account: string; txUrl?: string; addressUrl?: string;
}
export interface ChainScan {
  chainKey: string; chainId: number; chainName: string; testnet: boolean;
  status: 'ok' | 'error'; error?: string; scannedNote?: string; approvals: ApprovalItem[];
}
const LOOKBACK_BLOCKS = 250_000;
const MAX_CANDIDATES = 150;
function ownerTopic(account: string): string { return '0x' + account.toLowerCase().slice(2).padStart(64, '0'); }
async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out`)), ms); })]);
  } finally { if (t) clearTimeout(t); }
}
type Provider = Awaited<ReturnType<typeof evmProvider>>;
async function fetchLogs(provider: Provider, account: string, topic: string): Promise<{ logs: Awaited<ReturnType<Provider['getLogs']>>; note: string }> {
  const filter = { topics: [topic, ownerTopic(account)] };
  try {
    const logs = await withTimeout(provider.getLogs({ ...filter, fromBlock: 0, toBlock: 'latest' }), 15_000, 'Approval log scan');
    return { logs, note: 'Full history scan' };
  } catch { /* many public RPCs cap getLogs range; fall back to recent window */ }
  const latest = await withTimeout(provider.getBlockNumber(), 10_000, 'Block number');
  const start = Math.max(0, latest - LOOKBACK_BLOCKS);
  const out: Awaited<ReturnType<Provider['getLogs']>> = [];
  let chunk = 50_000; let from = start;
  while (from <= latest) {
    const to = Math.min(latest, from + chunk - 1);
    try {
      out.push(...await withTimeout(provider.getLogs({ ...filter, fromBlock: from, toBlock: to }), 15_000, 'Approval log scan'));
      from = to + 1;
    } catch (e) {
      if (chunk <= 2_000) throw e;
      chunk = Math.max(2_000, Math.floor(chunk / 2));
    }
  }
  return { logs: out, note: `Recent ${LOOKBACK_BLOCKS.toLocaleString()} blocks (RPC log limit)` };
}
async function tokenMeta(provider: Provider, chain: Chain, token: string, kind: ApprovalKind) {
  const known = (TOKENS[chain.id] ?? []).find((t) => sameAddress(t.contract, token));
  if (known) return { symbol: known.symbol, name: known.name ?? known.symbol, decimals: known.decimals ?? 18 };
  const call = async (data: string) => { try { return await withTimeout(provider.call({ to: token, data }), 6_000, 'Token metadata'); } catch { return null; } };
  const decodeStr = (hex: string | null): string | null => {
    if (!hex || hex === '0x') return null;
    try { const [s] = AbiCoder.defaultAbiCoder().decode(['string'], hex); return String(s).slice(0, 32) || null; } catch { return null; }
  };
  const [symHex, nameHex, decHex] = await Promise.all([call('0x95d89b41'), call('0x06fdde03'), kind === 'erc20' ? call('0x313ce567') : Promise.resolve(null)]);
  let decimals = 18;
  if (decHex && decHex !== '0x') { const d = Number(BigInt(decHex)); if (d >= 0 && d <= 36) decimals = d; }
  const short = `${token.slice(0, 6)}…${token.slice(-4)}`;
  return { symbol: decodeStr(symHex) ?? (kind === 'nft' ? 'NFT' : short), name: decodeStr(nameHex) ?? (kind === 'nft' ? 'NFT collection' : 'Token contract'), decimals };
}
async function scanChain(chain: Chain, account: string): Promise<ChainScan> {
  const base = { chainKey: chain.id, chainId: chain.chainId!, chainName: chain.name, testnet: !!chain.testnet };
  try {
    const provider = await evmProvider(chain);
    const [erc20, nft] = await Promise.all([
      fetchLogs(provider, account, APPROVAL_TOPIC),
      fetchLogs(provider, account, APPROVAL_FOR_ALL_TOPIC),
    ]);
    type Cand = { kind: ApprovalKind; token: string; spender: string; block: number };
    const byKey = new Map<string, Cand>();
    for (const log of erc20.logs) {
      const d = decodeApprovalLog(log); if (!d || !sameAddress(d.owner, account)) continue;
      const k = approvalKey(base.chainId, 'erc20', d.token, d.spender);
      const prev = byKey.get(k); const block = log.blockNumber ?? 0;
      if (!prev || block >= prev.block) byKey.set(k, { kind: 'erc20', token: d.token, spender: d.spender, block });
    }
    for (const log of nft.logs) {
      const d = decodeApprovalForAllLog(log); if (!d || !sameAddress(d.owner, account)) continue;
      const k = approvalKey(base.chainId, 'nft', d.token, d.operator);
      const prev = byKey.get(k); const block = log.blockNumber ?? 0;
      if (!prev || block >= prev.block) byKey.set(k, { kind: 'nft', token: d.token, spender: d.operator, block });
    }
    const cands = [...byKey.values()].sort((a, b) => b.block - a.block).slice(0, MAX_CANDIDATES);
    const approvals: ApprovalItem[] = [];
    await Promise.all(cands.map(async (c) => {
      try {
        const data = c.kind === 'erc20' ? encodeAllowance(account, c.spender) : encodeIsApprovedForAll(account, c.spender);
        const res = await withTimeout(provider.call({ to: c.token, data }), 8_000, 'Allowance check');
        if (!res || res === '0x') return;
        const value = BigInt(res);
        if (value === 0n) return; // already revoked / no longer approved
        const meta = await tokenMeta(provider, chain, c.token, c.kind);
        const unlimited = c.kind === 'nft' ? true : isUnlimitedAllowance(value);
        approvals.push({
          id: approvalKey(base.chainId, c.kind, c.token, c.spender), kind: c.kind,
          chainKey: chain.id, chainId: base.chainId, chainName: chain.name, nativeSymbol: chain.symbol,
          testnet: !!chain.testnet, token: getAddress(c.token), tokenSymbol: meta.symbol, tokenName: meta.name,
          decimals: meta.decimals, spender: getAddress(c.spender),
          allowanceRaw: c.kind === 'nft' ? 'all' : value.toString(),
          allowanceLabel: c.kind === 'nft' ? 'All NFTs in collection' : formatAllowance(value, meta.decimals),
          unlimited, account: getAddress(account), txUrl: chain.txUrl, addressUrl: chain.addressUrl,
        });
      } catch { /* skip unverifiable candidate; other approvals still show */ }
    }));
    approvals.sort((a, b) => Number(b.unlimited) - Number(a.unlimited) || a.tokenSymbol.localeCompare(b.tokenSymbol));
    return { ...base, status: 'ok', scannedNote: erc20.note === nft.note ? erc20.note : `${erc20.note}; NFT: ${nft.note}`, approvals };
  } catch (e) {
    return { ...base, status: 'error', error: e instanceof Error ? e.message : 'RPC unavailable', approvals: [] };
  }
}
/** Scan every supported EVM chain in parallel; one chain failing never blocks the rest. */
export async function scanApprovals(account: string): Promise<ChainScan[]> {
  const acct = normalizeAddress(account);
  return Promise.all(evmChains().map((c) => scanChain(c, acct)));
}
export async function activeEvmAccount(): Promise<string | null> {
  const seed = await walletService.getSeed();
  if (!seed) return null;
  const chain = evmChains()[0];
  return chain ? evmSigner(seed, chain).address : null;
}
/**
 * Revoke one approval. Re-authenticates with the wallet password first
 * (same vault.verify check as Settings / WalletConnect signing), then
 * validates chain/token/spender/account exactly before signing.
 * Calldata is built here from the validated spender only — no blind signing.
 */
export async function revokeApproval(item: ApprovalItem, password: string): Promise<string> {
  if (!password) throw new Error('Enter your wallet password to confirm.');
  const chain = evmChains().find((c) => c.id === item.chainKey);
  if (!chain || chain.chainId == null) throw new Error('Unsupported chain. Nothing was signed.');
  const target = validateRevokeTarget(
    { chainId: item.chainId, token: item.token, spender: item.spender, account: item.account }, chain.chainId);
  if (!(await vault.verify(password))) throw new Error('Wrong wallet password. Nothing was signed.');
  const seed = await walletService.getSeed();
  if (!seed) throw new Error('Wallet is locked. Unlock it and try again.');
  const signerAddress = evmSigner(seed, chain).address;
  if (!sameAddress(signerAddress, target.account)) throw new Error('Account mismatch: this approval belongs to a different account. Nothing was signed.');
  const data = item.kind === 'nft' ? encodeRevokeNft(target.spender) : encodeRevokeErc20(target.spender);
  const intentId = `revoke:${item.id}:${item.allowanceRaw}`;
  const sent = await evmSendOnce(chain, seed, async () => ({ to: getAddress(target.token), value: 0n, data }), intentId);
  return sent.hash;
}
