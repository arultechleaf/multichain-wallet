/**
 * Send-time address checks against address poisoning: scammers send dust from an address that
 * starts and ends like one you use, hoping you copy it from your history later.
 */
export type AddressRisk =
  | { level: 'danger'; kind: 'lookalike'; similarTo: string }
  | { level: 'warn'; kind: 'self' }
  | { level: 'info'; kind: 'new' }
  | { level: 'ok'; kind: 'known' };

const norm = (a: string, evm: boolean) => (evm ? a.toLowerCase().replace(/^0x/, '') : a.replace(/^(bc1|tb1|T)/, ''));

/** Same first 4 and last 4 characters but a different address. */
const looksLike = (a: string, b: string, evm: boolean) => {
  const x = norm(a, evm);
  const y = norm(b, evm);
  return x !== y && x.length > 10 && x.slice(0, 4) === y.slice(0, 4) && x.slice(-4) === y.slice(-4);
};

/**
 * @param to       address being sent to
 * @param own      this wallet's own addresses
 * @param history  counterparties from past transfers (newest first)
 */
export function checkAddress(to: string, own: string[], history: string[], evm: boolean): AddressRisk {
  const t = to.trim();
  if (!t) return { level: 'ok', kind: 'known' };
  const eq = (a: string) => (evm ? a.toLowerCase() === t.toLowerCase() : a === t);
  if (own.some(eq)) return { level: 'warn', kind: 'self' };
  const known = [...own, ...history];
  const similar = known.find((k) => looksLike(t, k, evm));
  if (similar && !history.some(eq)) return { level: 'danger', kind: 'lookalike', similarTo: similar };
  return history.some(eq) ? { level: 'ok', kind: 'known' } : { level: 'info', kind: 'new' };
}

/** Message shown on the Send screen for each risk. */
export function riskText(r: AddressRisk): string | null {
  switch (r.kind) {
    case 'lookalike':
      return `Possible address poisoning: this address looks like ${r.similarTo.slice(0, 8)}…${r.similarTo.slice(-6)} from your history but is different. Check every character before sending.`;
    case 'self':
      return 'This is your own address.';
    case 'new':
      return 'First time sending to this address. Double-check it with the recipient.';
    default:
      return null;
  }
}
