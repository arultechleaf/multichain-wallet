// @ts-ignore - upstream pino Logger type mismatch
import { getBytes, hexlify, toUtf8Bytes } from 'ethers';
import { evmSigner } from '../chains/evm';
import { CHAINS } from '../constants/chains';
import { walletService } from './wallet.service';

/**
 * WalletConnect v2 (Reown) for EVM dApps. Env-gated: set
 * NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID (from cloud.reown.com) to enable.
 * Supports session approval, personal_sign, eth_signTypedData_v4 and
 * eth_sendTransaction, each requiring explicit user approval in /connect.
 */
export const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? '';
export const wcEnabled = () => WC_PROJECT_ID.length > 0;
const METHODS = ['personal_sign', 'eth_signTypedData_v4', 'eth_sendTransaction', 'eth_sign'];
const EVENTS = ['accountsChanged', 'chainChanged'];

export type WcProposal = { id: number; name: string; url: string; chains: string[] };
export type WcRequest = { id: number; topic: string; method: string; params: unknown; chainId: string };
type Handler = { onProposal?: (p: WcProposal) => void; onRequest?: (r: WcRequest) => void; onSessions?: (s: { topic: string; name: string; url: string }[]) => void };

let wallet: any = null; let wcUtils: any = null;
let handler: Handler = {};
const evmChains = () => CHAINS.filter((c) => c.family === 'evm' && c.chainId);
async function address() { const seed = await walletService.getSeed(); if (!seed) throw new Error('Wallet is locked'); return evmSigner(seed).address; }
function sessions() { return wallet ? Object.values(wallet.getActiveSessions()).map((s: any) => ({ topic: s.topic, name: s.peer.metadata.name, url: s.peer.metadata.url })) : []; }

export async function initWalletConnect(h: Handler) {
  handler = h;
  if (!wcEnabled()) throw new Error('WalletConnect is not configured: set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID');
  if (wallet) { handler.onSessions?.(sessions()); return wallet; }
  const { Core } = await import('@walletconnect/core'); const { Web3Wallet } = await import('@walletconnect/web3wallet'); wcUtils = await import('@walletconnect/utils'); const core = new Core({ projectId: WC_PROJECT_ID });
  wallet = await Web3Wallet.init({ core, metadata: { name: 'ProofChain Wallet', description: 'Non-custodial multichain wallet', url: window.location.origin, icons: [`${window.location.origin}/icon.png`] } });
  wallet.on('session_proposal', (e: any) => handler.onProposal?.({ id: e.id, name: e.params.proposer.metadata.name, url: e.params.proposer.metadata.url, chains: e.params.requiredNamespaces?.eip155?.chains ?? e.params.optionalNamespaces?.eip155?.chains ?? [] }));
  wallet.on('session_request', (e: any) => handler.onRequest?.({ id: e.id, topic: e.topic, method: e.params.request.method, params: e.params.request.params, chainId: e.params.chainId }));
  wallet.on('session_delete', () => handler.onSessions?.(sessions()));
  handler.onSessions?.(sessions());
  return wallet;
}
export async function pairWalletConnect(uri: string) { if (!wallet) throw new Error('WalletConnect not initialized'); if (!uri.startsWith('wc:')) throw new Error('Paste a wc: pairing URI from the dApp'); await wallet.pair({ uri: uri.trim() }); }
export async function approveProposal(id: number) {
  if (!wallet) throw new Error('WalletConnect not initialized');
  const proposals = wallet.getPendingSessionProposals();
  const proposal = proposals[id];
  if (!proposal) throw new Error('Proposal expired');
  const addr = await address();
  const supported = evmChains().map((c) => `eip155:${c.chainId}`);
  const namespaces = wcUtils.buildApprovedNamespaces({ proposal, supportedNamespaces: { eip155: { chains: supported, methods: METHODS, events: EVENTS, accounts: supported.map((c) => `${c}:${addr}`) } } });
  await wallet.approveSession({ id, namespaces });
  handler.onSessions?.(sessions());
}
export async function rejectProposal(id: number) { await wallet?.rejectSession({ id, reason: wcUtils.getSdkError('USER_REJECTED') }); }
export async function disconnectSession(topic: string) { await wallet?.disconnectSession({ topic, reason: wcUtils.getSdkError('USER_DISCONNECTED') }); handler.onSessions?.(sessions()); }
async function respond(topic: string, id: number, result?: unknown, error?: string) {
  if (!wallet) return;
  await wallet.respondSessionRequest({ topic, response: error ? { id, jsonrpc: '2.0', error: { code: 5000, message: error } } : { id, jsonrpc: '2.0', result } });
}
export async function rejectRequest(r: WcRequest) { await respond(r.topic, r.id, undefined, 'User rejected'); }
export async function approveRequest(r: WcRequest) {
  const seed = await walletService.getSeed();
  if (!seed) throw new Error('Wallet is locked');
  const chainNum = Number(r.chainId.split(':')[1]);
  const chain = evmChains().find((c) => c.chainId === chainNum);
  const signer = evmSigner(seed, chain);
  const params = r.params as unknown[];
  try {
    let result: unknown;
    if (r.method === 'personal_sign' || r.method === 'eth_sign') {
      const raw = String(params[0]);
      result = await signer.signMessage(raw.startsWith('0x') ? getBytes(raw) : toUtf8Bytes(raw));
    } else if (r.method === 'eth_signTypedData_v4') {
      const typed = JSON.parse(String(params[1]));
      const { EIP712Domain, ...types } = typed.types ?? {};
      result = await signer.signTypedData(typed.domain, types, typed.message);
    } else if (r.method === 'eth_sendTransaction') {
      if (!chain) throw new Error(`Unsupported chain ${r.chainId}`);
      const tx = params[0] as Record<string, string>;
      const sent = await signer.sendTransaction({ to: tx.to, value: tx.value ? BigInt(tx.value) : 0n, data: tx.data ?? '0x', gasLimit: tx.gas ? BigInt(tx.gas) : undefined });
      result = sent.hash;
    } else throw new Error(`Unsupported method ${r.method}`);
    await respond(r.topic, r.id, result);
    return typeof result === 'string' ? result : hexlify(new Uint8Array());
  } catch (e) { await respond(r.topic, r.id, undefined, e instanceof Error ? e.message : 'Request failed'); throw e; }
}
