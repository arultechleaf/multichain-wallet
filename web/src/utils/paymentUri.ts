/**
 * Reads what a wallet QR code holds: a plain address, or a payment link such as
 * `ethereum:0xabc...@97?value=1e16`, `bitcoin:bc1...?amount=0.01`, `solana:...?amount=1`, `tron:T...`.
 */
export interface PaymentRequest {
  address: string;
  /** Human-readable amount (e.g. "0.01"), when the link carries one. */
  amount?: string;
  /** EVM chain id from `@<chainId>` (EIP-681). */
  chainId?: number;
}

/** wei-style integer (possibly in 1e18 notation) -> decimal string with 18 decimals. */
function fromWei(value: string): string | undefined {
  const n = Number(value);
  if (!isFinite(n) || n <= 0) return undefined;
  let big: bigint;
  try {
    big = /e/i.test(value) ? BigInt(Math.round(n)) : BigInt(value);
  } catch {
    return undefined;
  }
  const s = big.toString().padStart(19, '0');
  const whole = s.slice(0, -18);
  const frac = s.slice(-18).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}

export function parsePaymentUri(raw: string): PaymentRequest | null {
  const text = raw.trim();
  if (!text) return null;
  const m = /^([a-z]+):(?:\/\/)?([^?@/]+)(?:@(\d+))?(?:\/[^?]*)?(?:\?(.*))?$/i.exec(text);
  if (!m) return { address: text };

  const [, scheme, address, chain, query] = m;
  const params = new URLSearchParams(query ?? '');
  const req: PaymentRequest = { address };
  if (chain) req.chainId = Number(chain);

  if (scheme.toLowerCase() === 'ethereum') {
    const value = params.get('value');
    if (value) req.amount = fromWei(value);
  } else {
    const amount = params.get('amount');
    if (amount && Number(amount) > 0) req.amount = amount;
  }
  return req;
}
