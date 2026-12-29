import {
  PASSKEY_STORAGE_KEY, PasskeyError, b64urlDecode, b64urlEncode, classifyPasskeyError,
  parseEnrollment, passkeySupport, unwrapPhrases, wrapPhrases, type PasskeyEnrollment,
} from '../security/passkeyCore';

export function getPasskeyEnrollment(): PasskeyEnrollment | null {
  try { return parseEnrollment(localStorage.getItem(PASSKEY_STORAGE_KEY)); } catch { return null; }
}
export function hasPasskeyEnrollment(): boolean { return getPasskeyEnrollment() !== null; }
export function removePasskeyEnrollment(): void {
  try { localStorage.removeItem(PASSKEY_STORAGE_KEY); } catch { /* storage unavailable */ }
}
export function passkeyAvailability() {
  if (typeof window === 'undefined') return { supported: false, reason: 'Passkey unlock is only available in the browser.' };
  return passkeySupport({
    secureContext: window.isSecureContext,
    hasPublicKeyCredential: 'PublicKeyCredential' in window,
    hasCredentialsApi: !!navigator.credentials?.create && !!navigator.credentials?.get,
  });
}
type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };
function prfOutput(cred: Credential | null): Uint8Array | null {
  const ext = (cred as PublicKeyCredential | null)?.getClientExtensionResults?.() as PrfResults | undefined;
  const first = ext?.prf?.results?.first;
  return first ? new Uint8Array(first) : null;
}
async function assertPrf(credentialId: string, prfSalt: Uint8Array): Promise<Uint8Array> {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: b64urlDecode(credentialId) as BufferSource }],
      userVerification: 'required',
      timeout: 120000,
      extensions: { prf: { eval: { first: prfSalt as BufferSource } } } as AuthenticationExtensionsClientInputs,
    },
  });
  const out = prfOutput(cred);
  if (!out) throw new PasskeyError('unsupported', 'This passkey/browser does not provide the PRF secret needed for safe unlock, so passkey unlock is unavailable here. Your password still works.');
  return out;
}
/* Caller must have re-authenticated with the wallet password and passes the
   phrases obtained from vault.phrasesForPasskey(password). */
export async function enablePasskeyUnlock(phrases: Record<string, string>): Promise<void> {
  const availability = passkeyAvailability();
  if (!availability.supported) throw new PasskeyError('unsupported', availability.reason);
  const prfSalt = crypto.getRandomValues(new Uint8Array(32));
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { id: location.hostname, name: 'ProofChain Wallet' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'wallet-unlock', displayName: 'Wallet unlock' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        timeout: 120000,
        extensions: { prf: { eval: { first: prfSalt as BufferSource } } } as AuthenticationExtensionsClientInputs,
      },
    }) as PublicKeyCredential | null;
    if (!cred) throw new PasskeyError('cancelled', 'Passkey setup was cancelled. Nothing changed.');
    const credentialId = b64urlEncode(new Uint8Array(cred.rawId));
    // Some authenticators only return PRF output on assertion, not creation.
    const prf = prfOutput(cred) ?? await assertPrf(credentialId, prfSalt);
    const enrollment = await wrapPhrases(prf, phrases, credentialId, location.hostname, prfSalt);
    localStorage.setItem(PASSKEY_STORAGE_KEY, JSON.stringify(enrollment));
  } catch (e) {
    throw classifyPasskeyError(e);
  }
}
export async function unlockPhrasesWithPasskey(): Promise<Record<string, string>> {
  const enrollment = getPasskeyEnrollment();
  if (!enrollment) throw new PasskeyError('not-found', 'No passkey is set up on this device. Unlock with your password.');
  if (enrollment.rpId !== location.hostname) {
    removePasskeyEnrollment();
    throw new PasskeyError('stale', 'That passkey was set up for a different site address and was removed here. Unlock with your password.');
  }
  try {
    const prf = await assertPrf(enrollment.credentialId, b64urlDecode(enrollment.prfSalt));
    return await unwrapPhrases(prf, enrollment);
  } catch (e) {
    const err = classifyPasskeyError(e);
    if (err.kind === 'stale' || err.kind === 'not-found') removePasskeyEnrollment();
    throw err;
  }
}
