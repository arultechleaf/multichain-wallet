/* Passkey (WebAuthn PRF) unlock core.
   The password-encrypted vault stays the canonical copy and is never changed
   by this feature. A passkey enrollment is a SECOND ciphertext of the same
   recovery phrases, encrypted with a key derived (HKDF) from the WebAuthn
   PRF output, which only the authenticator can reproduce after fingerprint /
   face / PIN verification. Nothing plaintext is stored: no phrase, no private
   key, no wallet password, no plaintext vault key. If PRF is unavailable we
   store nothing and password unlock remains the only method. */
export const PASSKEY_STORAGE_KEY = 'pc.passkey.v1';
export type PasskeyEnrollment = {
  v: 1;
  credentialId: string; // base64url
  rpId: string;
  prfSalt: string; // base64url, public salt fed to the PRF extension
  hkdfSalt: string; // base64url
  iv: string; // base64url
  data: string; // base64url AES-GCM ciphertext of { v:1, phrases }
  createdAt: number;
};
export type PasskeyErrorKind = 'cancelled' | 'unsupported' | 'not-found' | 'stale' | 'unknown';
export class PasskeyError extends Error {
  kind: PasskeyErrorKind;
  constructor(kind: PasskeyErrorKind, message: string) { super(message); this.kind = kind; }
}
export function b64urlEncode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new PasskeyError('stale', 'Stored passkey data is damaged. Use your password, then set up passkey unlock again.');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const isB64 = (v: unknown, min = 8): v is string => typeof v === 'string' && v.length >= min && /^[A-Za-z0-9_-]+$/.test(v);
export function parseEnrollment(raw: string | null): PasskeyEnrollment | null {
  if (!raw) return null;
  try {
    const e = JSON.parse(raw) as Partial<PasskeyEnrollment>;
    if (e.v !== 1 || !isB64(e.credentialId, 16) || !isB64(e.prfSalt) || !isB64(e.hkdfSalt) || !isB64(e.iv) || !isB64(e.data, 32)) return null;
    if (typeof e.rpId !== 'string' || !e.rpId || typeof e.createdAt !== 'number') return null;
    return e as PasskeyEnrollment;
  } catch { return null; }
}
export function validatePhrases(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length || entries.length > 50) return null;
  const out: Record<string, string> = {};
  for (const [id, phrase] of entries) {
    if (!id || typeof phrase !== 'string') return null;
    const words = phrase.trim().split(/\s+/);
    if (![12, 15, 18, 21, 24].includes(words.length)) return null;
    out[id] = words.join(' ');
  }
  return out;
}
async function deriveKey(prfOutput: Uint8Array, hkdfSalt: Uint8Array): Promise<CryptoKey> {
  if (prfOutput.length < 32) throw new PasskeyError('unsupported', 'This passkey did not return a strong PRF secret, so passkey unlock was not enabled. Your password still works.');
  const base = await crypto.subtle.importKey('raw', prfOutput as BufferSource, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: hkdfSalt as BufferSource, info: new TextEncoder().encode('pc-passkey-unlock-v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}
export async function wrapPhrases(prfOutput: Uint8Array, phrases: Record<string, string>, credentialId: string, rpId: string, prfSalt: Uint8Array): Promise<PasskeyEnrollment> {
  const clean = validatePhrases(phrases);
  if (!clean) throw new PasskeyError('unknown', 'Wallet data could not be prepared for passkey unlock.');
  const hkdfSalt = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(prfOutput, hkdfSalt);
  const plain = new TextEncoder().encode(JSON.stringify({ v: 1, phrases: clean }));
  const data = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: new TextEncoder().encode(credentialId) }, key, plain as BufferSource,
  ));
  return { v: 1, credentialId, rpId, prfSalt: b64urlEncode(prfSalt), hkdfSalt: b64urlEncode(hkdfSalt), iv: b64urlEncode(iv), data: b64urlEncode(data), createdAt: Date.now() };
}
export async function unwrapPhrases(prfOutput: Uint8Array, enrollment: PasskeyEnrollment): Promise<Record<string, string>> {
  try {
    const key = await deriveKey(prfOutput, b64urlDecode(enrollment.hkdfSalt));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64urlDecode(enrollment.iv) as BufferSource, additionalData: new TextEncoder().encode(enrollment.credentialId) },
      key, b64urlDecode(enrollment.data) as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as { v?: number; phrases?: unknown };
    const phrases = parsed.v === 1 ? validatePhrases(parsed.phrases) : null;
    if (!phrases) throw new Error('bad payload');
    return phrases;
  } catch (e) {
    if (e instanceof PasskeyError) throw e;
    throw new PasskeyError('stale', 'This passkey no longer matches this wallet (it may have been changed or restored). It was removed from this device - unlock with your password and set it up again if you want.');
  }
}
export function classifyPasskeyError(e: unknown): PasskeyError {
  if (e instanceof PasskeyError) return e;
  const name = (e as { name?: string })?.name ?? '';
  const msg = e instanceof Error ? e.message : String(e);
  if (name === 'NotAllowedError' || /cancel|timed out|not allowed/i.test(msg))
    return new PasskeyError('cancelled', 'Passkey prompt was cancelled or timed out. Nothing changed - use your password or try the passkey again.');
  if (name === 'InvalidStateError' || /already exists|credential.*exists/i.test(msg))
    return new PasskeyError('unknown', 'A passkey for this wallet already exists on this device. Remove it in your device passkey settings, or keep using your password.');
  if (name === 'NotSupportedError' || /not supported|prf/i.test(msg))
    return new PasskeyError('unsupported', 'Passkey unlock is not supported on this browser/device (WebAuthn PRF is required). Your password still works.');
  if (/not found|no credential|unknown credential/i.test(msg))
    return new PasskeyError('not-found', 'That passkey was not found on this device - it may have been deleted. Unlock with your password, then set up passkey unlock again.');
  return new PasskeyError('unknown', 'Passkey unlock failed. Your password still works.');
}
export type PasskeySupport = { supported: boolean; reason: string };
export function passkeySupport(env: { secureContext: boolean; hasPublicKeyCredential: boolean; hasCredentialsApi: boolean }): PasskeySupport {
  if (!env.secureContext) return { supported: false, reason: 'Passkey unlock needs a secure (HTTPS) page.' };
  if (!env.hasPublicKeyCredential || !env.hasCredentialsApi)
    return { supported: false, reason: 'This browser does not support passkeys. Password unlock still works.' };
  return { supported: true, reason: 'Your device will confirm whether its passkey supports the PRF secret needed for safe unlock.' };
}
