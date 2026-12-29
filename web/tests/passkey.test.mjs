import { test } from 'node:test';
import assert from 'node:assert/strict';
const core = await import('../.test-build-security/passkeyCore.js');
const dummyPhrase = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
test('PRF wrap/unwrap round-trip, no plaintext stored', async () => {
  const prf = crypto.getRandomValues(new Uint8Array(32));
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const enrollment = await core.wrapPhrases(prf, { w1: dummyPhrase }, 'cred-1234567890abcd', 'example.com', salt);
  const stored = JSON.stringify(enrollment);
  assert.ok(!stored.includes('legal winner'));
  assert.ok(!stored.includes('password'));
  assert.deepEqual(await core.unwrapPhrases(prf, enrollment), { w1: dummyPhrase });
  assert.deepEqual(core.parseEnrollment(stored), enrollment);
});
test('wrong PRF secret is rejected as stale, not unlocked', async () => {
  const prf = crypto.getRandomValues(new Uint8Array(32));
  const enrollment = await core.wrapPhrases(prf, { w1: dummyPhrase }, 'cred-1234567890abcd', 'example.com', crypto.getRandomValues(new Uint8Array(32)));
  await assert.rejects(() => core.unwrapPhrases(crypto.getRandomValues(new Uint8Array(32)), enrollment), (e) => e.kind === 'stale');
});
test('weak/short PRF output never enrolls', async () => {
  await assert.rejects(
    () => core.wrapPhrases(new Uint8Array(8), { w1: dummyPhrase }, 'cred-1234567890abcd', 'example.com', crypto.getRandomValues(new Uint8Array(32))),
    (e) => e.kind === 'unsupported',
  );
});
test('damaged enrollment parses as none (password fallback)', () => {
  assert.equal(core.parseEnrollment(null), null);
  assert.equal(core.parseEnrollment('not json'), null);
  assert.equal(core.parseEnrollment(JSON.stringify({ v: 1, credentialId: 'x' })), null);
  assert.equal(core.validatePhrases({ w1: 'only three words' }), null);
});
test('support and error classification', () => {
  assert.equal(core.passkeySupport({ secureContext: false, hasPublicKeyCredential: true, hasCredentialsApi: true }).supported, false);
  assert.equal(core.passkeySupport({ secureContext: true, hasPublicKeyCredential: false, hasCredentialsApi: true }).supported, false);
  assert.equal(core.passkeySupport({ secureContext: true, hasPublicKeyCredential: true, hasCredentialsApi: true }).supported, true);
  const cancelled = Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
  assert.equal(core.classifyPasskeyError(cancelled).kind, 'cancelled');
  const unsupported = Object.assign(new Error('no'), { name: 'NotSupportedError' });
  assert.equal(core.classifyPasskeyError(unsupported).kind, 'unsupported');
});
test('base64url round-trip', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(33));
  assert.deepEqual(core.b64urlDecode(core.b64urlEncode(bytes)), bytes);
});
