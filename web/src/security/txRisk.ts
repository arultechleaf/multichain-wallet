/* Pre-signing scam check. Pure decoding + rules, plus an optional simulation
   against the chain RPC already configured in this app. No third-party risk
   API and no address is sent anywhere new: eth_call / eth_getCode go to the
   same RPC the wallet already uses for that chain. Unknown is labelled
   unknown - this never claims a transaction is "safe". */
export type RiskLevel = 'green' | 'yellow' | 'red';
export type RiskFinding = { level: RiskLevel; title: string; detail: string };
export type DecodedCall = {
  selector: string; name: string; spender?: string; recipient?: string;
  from?: string; amount?: bigint; operator?: string; approved?: boolean;
};
export type TxRiskInput = {
  method?: string; from?: string; to?: string | null;
  valueWei?: bigint | string | number; data?: string;
  chainId?: number; expectedChainId?: number; isTestnet?: boolean;
  knownAddresses?: string[]; ownAddresses?: string[];
  knownContract?: boolean;
  contractCode?: 'contract' | 'eoa' | 'unknown';
  simulation?: 'ok' | 'revert' | 'unknown'; simulationDetail?: string;
  typedData?: unknown; message?: string;
  largeShareOfBalance?: boolean;
};
export type TxRisk = { level: RiskLevel; summary: string; findings: RiskFinding[]; decoded: DecodedCall | null };
const ZERO = '0x0000000000000000000000000000000000000000';
const BURN = '0x000000000000000000000000000000000000dead';
export const UNLIMITED_THRESHOLD = (1n << 255n);
const norm = (a?: string | null) => (a ?? '').trim().toLowerCase();
export const isAddress = (a?: string | null) => /^0x[0-9a-fA-F]{40}$/.test((a ?? '').trim());
export function parseWei(v: bigint | string | number | undefined): bigint {
  if (v === undefined || v === null || v === '') return 0n;
  try { return typeof v === 'bigint' ? v : BigInt(v as string); } catch { return 0n; }
}
function word(data: string, i: number): string {
  const start = 10 + i * 64;
  return data.slice(start, start + 64).padStart(64, '0');
}
const addrWord = (data: string, i: number) => '0x' + word(data, i).slice(24).toLowerCase();
const uintWord = (data: string, i: number) => { try { return BigInt('0x' + (word(data, i) || '0')); } catch { return 0n; } };
export function decodeCall(data?: string): DecodedCall | null {
  const d = (data ?? '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{8,}$/.test(d)) return null;
  const selector = d.slice(0, 10);
  switch (selector) {
    case '0x095ea7b3': return { selector, name: 'approve', spender: addrWord(d, 0), amount: uintWord(d, 1) };
    case '0x39509351': return { selector, name: 'increaseAllowance', spender: addrWord(d, 0), amount: uintWord(d, 1) };
    case '0xa457c2d7': return { selector, name: 'decreaseAllowance', spender: addrWord(d, 0), amount: uintWord(d, 1) };
    case '0xa22cb465': return { selector, name: 'setApprovalForAll', operator: addrWord(d, 0), approved: uintWord(d, 1) !== 0n };
    case '0xa9059cbb': return { selector, name: 'transfer', recipient: addrWord(d, 0), amount: uintWord(d, 1) };
    case '0x23b872dd': return { selector, name: 'transferFrom', from: addrWord(d, 0), recipient: addrWord(d, 1), amount: uintWord(d, 2) };
    case '0x42842e0e': return { selector, name: 'safeTransferFrom', from: addrWord(d, 0), recipient: addrWord(d, 1), amount: uintWord(d, 2) };
    case '0xb88d4fde': return { selector, name: 'safeTransferFrom', from: addrWord(d, 0), recipient: addrWord(d, 1), amount: uintWord(d, 2) };
    case '0xd505accf': return { selector, name: 'permit', from: addrWord(d, 0), spender: addrWord(d, 1), amount: uintWord(d, 2) };
    case '0xac9650d8': return { selector, name: 'multicall' };
    case '0x1cff79cd': return { selector, name: 'execute' };
    default: return { selector, name: 'unknown' };
  }
}
export function isLookalike(address: string, known: string[]): string | null {
  const a = norm(address);
  if (!isAddress(a)) return null;
  for (const k of known) {
    const knownAddr = norm(k);
    if (!isAddress(knownAddr) || knownAddr === a) continue;
    if (a.slice(2, 6) === knownAddr.slice(2, 6) && a.slice(-4) === knownAddr.slice(-4)) return knownAddr;
  }
  return null;
}
type PermitInfo = { spender?: string; value?: bigint; deadline?: bigint };
export function permitFromTypedData(typedData: unknown): PermitInfo | null {
  try {
    const td = typeof typedData === 'string' ? JSON.parse(typedData) : typedData;
    if (!td || typeof td !== 'object') return null;
    const t = td as { primaryType?: string; message?: Record<string, unknown> };
    if (!/permit/i.test(t.primaryType ?? '')) return null;
    const m = t.message ?? {};
    const spender = typeof m.spender === 'string' ? m.spender : undefined;
    let value: bigint | undefined;
    try { if (m.value !== undefined) value = BigInt(m.value as string); } catch { value = undefined; }
    let deadline: bigint | undefined;
    try { if (m.deadline !== undefined) deadline = BigInt(m.deadline as string); } catch { deadline = undefined; }
    return { spender, value, deadline };
  } catch { return null; }
}
const rank: Record<RiskLevel, number> = { green: 0, yellow: 1, red: 2 };
export function assessTxRisk(input: TxRiskInput): TxRisk {
  const findings: RiskFinding[] = [];
  const add = (level: RiskLevel, title: string, detail: string) => findings.push({ level, title, detail });
  const to = norm(input.to);
  const from = norm(input.from);
  const value = parseWei(input.valueWei);
  const data = (input.data ?? '0x').trim().toLowerCase();
  const hasData = /^0x[0-9a-f]{8,}$/.test(data);
  const decoded = hasData ? decodeCall(data) : null;
  const known = [...(input.knownAddresses ?? []), ...(input.ownAddresses ?? [])].map(norm).filter(isAddress);
  const own = (input.ownAddresses ?? []).map(norm);
  if (input.chainId && input.expectedChainId && input.chainId !== input.expectedChainId)
    add('red', 'Chain mismatch', `This request is for chain ${input.chainId}, but the wallet is set to chain ${input.expectedChainId}. Signing on the wrong chain can send funds somewhere unexpected.`);
  if (input.method === 'eth_sign')
    add('red', 'Blind signing request (eth_sign)', 'This asks you to sign an unreadable hash. It can authorise moving your funds. Only continue if you started this yourself and fully trust the site.');
  const permit = permitFromTypedData(input.typedData);
  if (permit) {
    if (permit.value !== undefined && permit.value >= UNLIMITED_THRESHOLD)
      add('red', 'Unlimited permit', `This signature gives ${permit.spender ?? 'a spender'} permission to move ALL of this token, with no transaction fee and no on-chain approval to revoke first. Scam sites use permits to drain wallets.`);
    else
      add('yellow', 'Permit signature (gasless approval)', `This signature lets ${permit.spender ?? 'a spender'} move tokens without a separate approval transaction. Check the spender and amount carefully.`);
  }
  if (!to && hasData)
    add('red', 'Contract creation', 'This deploys a new smart contract. A normal swap or payment never needs you to deploy a contract.');
  if (to === ZERO) add('red', 'Zero address', 'The recipient is the zero address. Funds sent there are lost forever.');
  if (to === BURN) add('yellow', 'Burn address', 'The recipient looks like a burn address. Funds sent there cannot be recovered.');
  if (decoded) {
    if ((decoded.name === 'approve' || decoded.name === 'increaseAllowance') && decoded.amount !== undefined) {
      if (decoded.amount >= UNLIMITED_THRESHOLD)
        add('red', 'Unlimited token approval', `This lets ${decoded.spender} move ALL of this token from your wallet, now and in future, until you revoke it. Prefer an exact-amount approval.`);
      else if (decoded.amount > 0n)
        add('yellow', 'Token approval', `This lets ${decoded.spender} move up to the approved amount of this token. Make sure you recognise that spender.`);
      else add('green', 'Approval revoked', 'This sets the allowance to zero, which removes a spender permission.');
    }
    if (decoded.name === 'setApprovalForAll') {
      if (decoded.approved)
        add('red', 'Approval for ALL NFTs/tokens', `This lets ${decoded.operator} move every item in this collection from your wallet. This is a common drainer pattern.`);
      else add('green', 'Approval-for-all removed', 'This switches off an operator permission.');
    }
    if (decoded.name === 'transferFrom' || decoded.name === 'safeTransferFrom') {
      if (decoded.from && from && decoded.from !== from)
        add('red', 'Moving someone else\u2019s tokens', `This transferFrom moves tokens from ${decoded.from}, not from your account. Check this is really what you intend.`);
      else if (decoded.recipient && !own.includes(decoded.recipient))
        add('yellow', 'transferFrom to another address', `Tokens will move to ${decoded.recipient}. Confirm that recipient is correct.`);
    }
    if (decoded.name === 'permit' && decoded.amount !== undefined) {
      if (decoded.amount >= UNLIMITED_THRESHOLD)
        add('red', 'Unlimited permit', `This permit gives ${decoded.spender} permission to move ALL of this token.`);
      else add('yellow', 'Permit', `This permit lets ${decoded.spender} move tokens. Check the spender and amount.`);
    }
    if (decoded.name === 'multicall' || decoded.name === 'execute')
      add('yellow', 'Batched calls', 'This bundles several contract calls into one transaction, so each inner call cannot be shown separately here. Only continue on a site you trust.');
    if (decoded.name === 'unknown')
      add('yellow', 'Unknown contract call', `The wallet cannot decode this contract function (${decoded.selector}). Unknown does not mean safe - only continue if you started this on a site you trust.`);
  }
  if (value > 0n && hasData)
    add('yellow', 'Coins plus contract call', 'This sends native coins AND calls a contract. Check both the amount and the contract are expected.');
  const counterparty = decoded?.spender ?? decoded?.operator ?? decoded?.recipient ?? (to || undefined);
  if (counterparty && isAddress(counterparty)) {
    const lookalike = isLookalike(counterparty, known);
    if (lookalike)
      add('red', 'Possible address-poisoning lookalike', `${counterparty} starts and ends like your known address ${lookalike} but is a different address. Scammers plant lookalikes in history so you copy the wrong one. Compare every character.`);
    else if (known.length && !known.includes(norm(counterparty)) && !decoded)
      add('yellow', 'First-time recipient', 'You have not saved or used this recipient before in this wallet. Double-check the full address from a trusted source.');
  }
  if (hasData && input.contractCode === 'eoa')
    add('yellow', 'Contract call to a non-contract', 'The destination has no contract code on this chain, so the call data will do nothing but any coins sent still move.');
  if (hasData && input.contractCode === 'unknown' && !input.knownContract && decoded?.name !== 'unknown')
    add('yellow', 'Contract not verified here', 'The wallet could not confirm this contract on-chain. Treat its identity as unknown.');
  if (input.largeShareOfBalance)
    add('red', 'Large share of your balance', 'This moves more than half of the balance shown for this asset. Pause and re-check the amount and recipient.');
  if (input.simulation === 'revert')
    add('red', 'Simulation says this will fail', input.simulationDetail ? `The network simulation reverted: ${input.simulationDetail}. Signing would likely waste gas.` : 'The network simulation reverted. Signing would likely waste gas.');
  else if (input.simulation === 'unknown')
    add('yellow', 'Simulation unavailable (unknown)', 'The wallet could not simulate this on the network, so the result is unknown - not confirmed safe.');
  else if (input.simulation === 'ok')
    add('green', 'Simulation passed', 'A network simulation of this exact transaction did not revert. That checks execution, not whether the recipient is honest.');
  if (input.isTestnet)
    add('green', 'Testnet', 'This is a test network, so no real funds move. The checks above still apply to the request itself.');
  if (!findings.length)
    add('green', 'No scam patterns found', 'No known risk patterns were found in this request. That is not a guarantee - still check the recipient and amount.');
  const level = findings.reduce<RiskLevel>((worst, f) => (rank[f.level] > rank[worst] ? f.level : worst), 'green');
  const summary = level === 'red' ? 'High risk - read every warning before signing.'
    : level === 'yellow' ? 'Caution - check the warnings before signing.'
    : 'No scam patterns found - still verify recipient and amount.';
  return { level, summary, findings, decoded };
}
async function rpcCall(rpcUrl: string, method: string, params: unknown[], timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const json = await res.json() as { result?: unknown; error?: { message?: string } };
    if (json.error) throw new Error(json.error.message || 'RPC error');
    return json.result;
  } finally { clearTimeout(timer); }
}
export async function simulateTx(args: {
  rpcUrl?: string; from?: string; to?: string | null; valueWei?: bigint | string; data?: string; timeoutMs?: number;
}): Promise<{ simulation: 'ok' | 'revert' | 'unknown'; simulationDetail?: string; contractCode: 'contract' | 'eoa' | 'unknown' }> {
  if (!args.rpcUrl || !args.to) return { simulation: 'unknown', contractCode: 'unknown' };
  const timeoutMs = args.timeoutMs ?? 4000;
  const tx: Record<string, string> = { to: args.to };
  if (args.from) tx.from = args.from;
  const value = parseWei(args.valueWei);
  if (value > 0n) tx.value = '0x' + value.toString(16);
  if (args.data && args.data !== '0x') tx.data = args.data;
  const [call, code] = await Promise.allSettled([
    rpcCall(args.rpcUrl, 'eth_call', [tx, 'latest'], timeoutMs),
    rpcCall(args.rpcUrl, 'eth_getCode', [args.to, 'latest'], timeoutMs),
  ]);
  const contractCode = code.status === 'fulfilled'
    ? (typeof code.value === 'string' && code.value !== '0x' && code.value.length > 2 ? 'contract' : 'eoa')
    : 'unknown';
  if (call.status === 'fulfilled') return { simulation: 'ok', contractCode };
  const detail = call.reason instanceof Error ? call.reason.message : '';
  if (/revert|execution/i.test(detail)) return { simulation: 'revert', simulationDetail: detail.slice(0, 180), contractCode };
  return { simulation: 'unknown', contractCode };
}
