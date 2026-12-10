/**
 * End-to-end sign-in check against a running API.
 * Run: npm run backend (in another terminal), then: npm run test:e2e
 */
import { Wallet } from 'ethers';

const API = process.env.API_URL ?? 'http://localhost:3000/api';

async function call(path: string, body?: unknown, token?: string) {
  const res = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

(async () => {
  const wallet = Wallet.createRandom();
  const { message } = await call('/auth/nonce', { address: wallet.address });
  const { accessToken } = await call('/auth/verify', { address: wallet.address, signature: await wallet.signMessage(message) });
  const me = await call('/users/me', undefined, accessToken);
  if (me.address !== wallet.address.toLowerCase()) throw new Error('address mismatch');
  const w = await call('/wallets', { address: wallet.address, chainId: 'ethereum', label: 'Main' }, accessToken);
  const proof = await call('/proofs', { hash: '0x' + 'ab'.repeat(32), label: 'test doc' }, accessToken);
  const list = await call('/proofs', undefined, accessToken);
  console.log('PASS', { user: me.id, wallet: w.id, proof: proof.id, proofs: list.length });
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
